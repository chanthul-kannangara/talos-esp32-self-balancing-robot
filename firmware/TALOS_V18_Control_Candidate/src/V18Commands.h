#pragma once

bool allActuatorsOff();

const char *actuationBlocker() {
  if (captureRequest.id[0]) return "Endpoint capture is in progress. Keep the robot still.";
  if (serialControlActive) return "USB owns control. Send remote over USB with the robot supported.";
  if ((int32_t)(millis() - startupCompleteMs) < 0) return "Sensor startup is not complete.";
  if ((int32_t)(emergencyStopActiveUntilMs - millis()) > 0) return "Stop cooldown active. Retry after it clears.";
  if (imuFaultStreak || !lastImuSampleUs ||
      (uint32_t)(micros() - lastImuSampleUs) >= IMU_STALE_LIMIT_US)
    return "No fresh MPU6050 sample. Check logic power and I2C wiring; keep servo power off.";
  if (sensorFault) return "IMU fault latched. With outputs off and the robot supported and still, send imu-reset over USB.";
  if (!leftEncoder.busResponded || !rightEncoder.busResponded)
    return !leftEncoder.busResponded && !rightEncoder.busResponded ? "Neither AS5600 answered on I2C. Check logic power and both buses." :
           !leftEncoder.busResponded ? "Left AS5600 not answering on I2C." : "Right AS5600 not answering on I2C.";
  if (!leftEncoder.valid || !rightEncoder.valid || legEncoderFaultActive ||
      (uint32_t)(micros() - leftEncoder.lastValidUs) >= LEG_ENCODER_STALE_LIMIT_US ||
      (uint32_t)(micros() - rightEncoder.lastValidUs) >= LEG_ENCODER_STALE_LIMIT_US)
    return "AS5600 feedback invalid/stale. Check both magnet fields and wiring; raw angle changes are not sufficient.";
  return "";
}

const char *standBlocker() {
  const char *blocked = actuationBlocker();
  if (*blocked) return blocked;
  if (armed || benchModeActive) return "Stop balance/bench mode before requesting stand.";
  if (!heightCalibrationValid) return "Capture healthy bent and extended encoder endpoints before stand.";
  return "";
}

const char *balanceBlocker() {
  const char *blocked = actuationBlocker();
  if (*blocked) return blocked;
  if (!standingEnabled || benchModeActive) return "Use Hold current pose or Stand first; bench mode cannot balance.";
  if (explicitHeightMotion) return "Wait for the height trajectory to finish.";
  if (!legTrackingGuard.settled) {
    if (controlTrackingErrorDeg > talos::settleMaxErrorDeg) return "Hip tracking error exceeds 1.5 degrees.";
    if (fmaxf(fabsf(leftEncoder.velocityDps), fabsf(rightEncoder.velocityDps)) > talos::settleMaxVelocityDps)
      return "Hip speed exceeds 3 degrees per second.";
    return "Wait for 1.2 seconds of settled hip tracking.";
  }
  return startupBlocker();
}

void queueControlRequest(JsonDocument &control) {
  JsonObjectConst payload = control["actionRequest"].as<JsonObjectConst>();
  if (payload.isNull()) return;
  ControlRequest request;
  if (!payload["id"].is<const char *>() || !payload["action"].is<const char *>() ||
      strlen(payload["id"].as<const char *>()) >= sizeof(request.id) ||
      strlen(payload["action"].as<const char *>()) >= sizeof(request.action) ||
      !payload["bootId"].is<uint32_t>() || !payload["safetyEpoch"].is<uint32_t>() ||
      !payload["deadlineMs"].is<uint32_t>() || !payload["sequence"].is<uint64_t>()) return;
  strlcpy(request.id, payload["id"] | "", sizeof(request.id));
  strlcpy(request.action, payload["action"] | "", sizeof(request.action));
  request.sequence = payload["sequence"] | (uint64_t)0;
  request.bootId = payload["bootId"] | (uint32_t)0;
  request.safetyEpoch = payload["safetyEpoch"] | (uint32_t)0;
  request.deadlineMs = payload["deadlineMs"] | (uint32_t)0;
  request.position = payload["position"] | NAN;
  request.speed = payload["speed"] | NAN;
  request.left = payload["left"] | NAN;
  request.right = payload["right"] | NAN;
  if (!*request.id || request.bootId != poseStreamBootId ||
      !controlSequenceGate.accept(request.sequence)) return;
  request.receivedUs = micros();
  if (!talos::freshDeadline(millis(), request.deadlineMs)) {
    recordControlResult(request, "rejected", "Old boot or expired request. Wait for fresh telemetry and retry.");
    return;
  }
  if (!controlRequestQueue || xQueueSend(controlRequestQueue, &request, 0) != pdTRUE)
    recordControlResult(request, "rejected", "Command queue busy. Wait for telemetry and retry.");
  else queuedDuringPoll = true;
}

void serviceControlRequest() {
  if (driveExpiresMs && (int32_t)(millis() - driveExpiresMs) >= 0) {
    dashboardMotion = DashboardMotion::STOP;
    driveExpiresMs = 0;
  }
  ControlRequest request;
  if (!controlRequestQueue || xQueueReceive(controlRequestQueue, &request, 0) != pdTRUE) return;
  readinessDirty = true;
  if (request.bootId != poseStreamBootId || !talos::freshDeadline(millis(), request.deadlineMs)) {
    recordControlResult(request, "rejected", "Request expired before execution; no movement started.");
    return;
  }
  if (!strcmp(request.action, "off")) {
    beginEmergencyStop(BalanceStopReason::DASHBOARD_OFF);
    recordControlResult(request, "accepted", "All four outputs neutralized on the ESP32.");
    return;
  }
  if (!strcmp(request.action, "stop")) {
    dashboardMotion = DashboardMotion::STOP;
    driveExpiresMs = 0;
    recordControlResult(request, "accepted", "Drive setpoint stopped; existing local balance/hold stays active.");
    return;
  }
  const char *blocked = actuationBlocker();
  if (!talos::validSession(request.bootId, poseStreamBootId, request.safetyEpoch, controlSafetyEpoch)) {
    recordControlResult(request, "rejected", "A stop or fault invalidated this request. Wait for fresh telemetry and retry.");
    return;
  }
  if (*blocked) { recordControlResult(request, "rejected", blocked); return; }

  if (!strcmp(request.action, "capture-bent") || !strcmp(request.action, "capture-extended")) {
    if (!allActuatorsOff() || benchModeActive) {
      recordControlResult(request, "rejected", "Capture requires all four outputs neutral.");
      return;
    }
    captureRequest = request;
    captureWindow = {};
    strlcpy(postureCommandAckId, request.id, sizeof(postureCommandAckId));
    strlcpy(postureCommandState, "capturing", sizeof(postureCommandState));
    strlcpy(postureCommandMessage, "Sampling both hips. Keep still.", sizeof(postureCommandMessage));
    return;
  }
  if (!strcmp(request.action, "hold-current") || !strcmp(request.action, "bench-hold") ||
      !strcmp(request.action, "stand")) {
    if (armed || benchModeActive || wheelManualTestActive) {
      recordControlResult(request, "rejected", "Turn all outputs off before changing hold mode."); return;
    }
    if (!strcmp(request.action, "stand") && *standBlocker()) {
      recordControlResult(request, "rejected", standBlocker()); return;
    }
    explicitHeightMotion = false;
    legTrackingGuard.reset();
    leftStandTargetDeg = leftEncoder.angleDeg;
    rightStandTargetDeg = rightEncoder.angleDeg;
    standPoseCaptured = true;
    enableStandingHold();
    benchModeActive = !strcmp(request.action, "bench-hold");
    leftRequestedJointDeg = leftStandTargetDeg;
    rightRequestedJointDeg = rightStandTargetDeg;
    dashboardArmRequested = false;
    dashboardMotion = DashboardMotion::STOP;
    neutralWheels();
    if (!strcmp(request.action, "stand")) {
      requestedHeightExtension = 0.90f;
      legMotionSpeedPercent = 35;
      explicitHeightMotion = true;
      postureMotionStartedMs = millis();
    }
    recordControlResult(request, "accepted", explicitHeightMotion
        ? "Standing toward 90% calibrated extension, slowly. Wheels OFF; completion requires tracking."
        : "Holding each measured leg angle independently. Wheels OFF.");
  } else if (!strcmp(request.action, "balance")) {
    blocked = balanceBlocker();
    if (*blocked) { recordControlResult(request, "rejected", blocked); return; }
    pidIntegral = 0.0f;
    pidOutput = 0.0f;
    dashboardMotion = DashboardMotion::STOP;
    dashboardArmRequested = true;
    lastBalanceStopReason = BalanceStopReason::NONE;
    armed = true;
    enterAutoState(AutoStartupState::RUNNING);
    recordControlResult(request, "accepted", "Local balance enabled after leg-settle and upright checks.");
  } else if (!strcmp(request.action, "height")) {
    if (armed || !standingEnabled || benchModeActive || !heightCalibrationValid ||
        !isfinite(request.position) || request.position < 0 || request.position > 100 ||
        !isfinite(request.speed) || request.speed < 0 || request.speed > 100) {
      recordControlResult(request, "rejected", "Height needs balance off, normal hold, calibrated endpoints, and 0..100% values."); return;
    }
    requestedHeightExtension = request.position / 100.0f;
    legMotionSpeedPercent = (int)request.speed;
    explicitHeightMotion = request.speed > 0;
    postureMotionStartedMs = millis();
    legTrackingGuard.reset();
    recordControlResult(request, "accepted", explicitHeightMotion
        ? "Extension target accepted. Percentage is based on encoder endpoints, not measured height."
        : "Height trajectory paused at the current targets.");
  } else if (!strcmp(request.action, "joint")) {
    const bool accepted = requestJointBend(request.left, request.right, request.speed);
    legTrackingGuard.reset();
    recordControlResult(request, accepted ? "accepted" : "rejected", jointCommandMessage);
  } else if (!strcmp(request.action, "forward") || !strcmp(request.action, "backward") ||
             !strcmp(request.action, "left") || !strcmp(request.action, "right")) {
    if (!armed || dashboardBalanceOnly) { recordControlResult(request, "rejected", "Driving requires balance ON and Manual mode."); return; }
    dashboardMotion = parseDashboardMotion(request.action);
    driveExpiresMs = millis() + 1000;
    recordControlResult(request, "accepted", "One-second drive pulse accepted; local balance continues afterward.");
  } else {
    recordControlResult(request, "rejected", "Unsupported action.");
  }
}

void serviceCalibrationCapture() {
  if (!captureRequest.id[0]) return;
  const bool valid = talos::validSession(captureRequest.bootId, poseStreamBootId,
                                         captureRequest.safetyEpoch, controlSafetyEpoch) &&
      talos::freshDeadline(millis(), captureRequest.deadlineMs) &&
      allActuatorsOff() && !serialControlActive && !sensorFault && !imuFaultStreak &&
      !legEncoderFaultActive && leftEncoder.valid && rightEncoder.valid &&
      (uint32_t)(micros() - leftEncoder.lastValidUs) < LEG_PERIOD_US &&
      (uint32_t)(micros() - rightEncoder.lastValidUs) < LEG_PERIOD_US;
  const auto result = captureWindow.sample(valid, leftEncoder.angleDeg, rightEncoder.angleDeg);
  if (result == talos::CaptureWindow::Result::WAITING) return;
  const bool bent = !strcmp(captureRequest.action, "capture-bent");
  const bool saved = result == talos::CaptureWindow::Result::READY &&
                     storeEndpoint(bent, captureWindow.left(), captureWindow.right());
  strlcpy(postureCommandState, saved ? "captured" : "refused", sizeof(postureCommandState));
  const char *message = saved ? (bent ? "Bent endpoint saved." : "Extended endpoint saved.") :
      result == talos::CaptureWindow::Result::FAILED ?
      "Capture cancelled: expired, moving, changed state or invalid feedback. Check both hips." :
      "Capture refused: invalid endpoint separation or storage failure. Check both reference angles.";
  strlcpy(postureCommandMessage, message, sizeof(postureCommandMessage));
  recordControlResult(captureRequest, saved ? "accepted" : "rejected", message);
  captureRequest = {};
  readinessDirty = true;
}

void publishControlReadiness() {
  static uint32_t previousMs = 0, previousEpoch = 0;
  const uint32_t now = millis();
  if (!readinessDirty && previousEpoch == controlSafetyEpoch && now - previousMs < talos::readinessIntervalMs) return;
  readinessDirty = false;
  previousMs = now;
  previousEpoch = controlSafetyEpoch;
  ControlReadiness snapshot;
  snapshot.imuFault = imuFaultReason;
  snapshot.calibrationSamples = imuCalibrationSamples;
  snapshot.leftField = leftField;
  snapshot.rightField = rightField;
  strlcpy(snapshot.hold, actuationBlocker(), sizeof(snapshot.hold));
  strlcpy(snapshot.stand, standBlocker(), sizeof(snapshot.stand));
  strlcpy(snapshot.balance, balanceBlocker(), sizeof(snapshot.balance));
  snapshot.settled = legTrackingGuard.settled;
  snapshot.progressMs = legTrackingGuard.progressMs;
  snapshot.trackingErrorDeg = standingEnabled ? controlTrackingErrorDeg : 0;
  snapshot.trackingSpeedDps = fmaxf(fabsf(leftEncoder.velocityDps), fabsf(rightEncoder.velocityDps));
  snapshot.uptime = now;
  snapshot.safetyEpoch = controlSafetyEpoch;
  portENTER_CRITICAL(&controlFeedbackMux);
  controlReadiness = snapshot;
  portEXIT_CRITICAL(&controlFeedbackMux);
}
