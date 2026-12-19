#pragma once
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include "ControlSafety.h"

struct ControlRequest {
  char id[72] = {};
  char action[24] = {};
  uint64_t sequence = 0;
  uint32_t bootId = 0;
  uint32_t safetyEpoch = 0;
  uint32_t deadlineMs = 0;
  uint32_t receivedUs = 0;
  float position = NAN;
  float speed = NAN;
  float left = NAN;
  float right = NAN;
};
struct ControlFeedback {
  uint32_t revision = 0;
  uint32_t decisionUs = 0;
  char id[72] = {};
  char action[24] = {};
  char state[24] = "idle";
  char message[180] = "No command executed.";
};
talos::ImuFault imuFaultReason = talos::ImuFault::NONE;
int imuCalibrationSamples = 0;
talos::FieldHistory leftField, rightField;

struct ControlReadiness {
  char hold[180] = "Waiting for sensor startup.";
  talos::ImuFault imuFault = talos::ImuFault::NONE;
  int calibrationSamples = 0;
  talos::FieldHistory leftField, rightField;
  char stand[180] = "Waiting for sensor startup.";
  char balance[180] = "Enable leg hold first.";
  bool settled = false;
  uint32_t progressMs = 0;
  float trackingErrorDeg = 0;
  float trackingSpeedDps = 0;
  uint32_t uptime = 0;
  uint32_t safetyEpoch = 0;
};
QueueHandle_t controlRequestQueue = nullptr;
portMUX_TYPE controlFeedbackMux = portMUX_INITIALIZER_UNLOCKED;
ControlRequest captureRequest;
talos::CaptureWindow captureWindow;
ControlFeedback controlFeedback;
ControlReadiness controlReadiness;
talos::SequenceGate controlSequenceGate;
talos::TrackingGuard legTrackingGuard;
talos::SensorRetryCadence imuRetry, leftEncoderRetry, rightEncoderRetry;
bool readinessDirty = true;
bool queuedDuringPoll = false;
bool explicitHeightMotion = false;
uint32_t postureMotionStartedMs = 0;
uint32_t driveExpiresMs = 0;
volatile uint32_t controlSafetyEpoch = 0;
volatile bool dashboardBalanceOnly = false;
float controlTrackingErrorDeg = 0.0f;

void recordControlResult(const ControlRequest &request, const char *state, const char *message) {
  const uint32_t decisionUs = micros() - request.receivedUs;
  portENTER_CRITICAL(&controlFeedbackMux);
  ++controlFeedback.revision;
  controlFeedback.decisionUs = decisionUs;
  strlcpy(controlFeedback.id, request.id, sizeof(controlFeedback.id));
  strlcpy(controlFeedback.action, request.action, sizeof(controlFeedback.action));
  strlcpy(controlFeedback.state, state, sizeof(controlFeedback.state));
  strlcpy(controlFeedback.message, message, sizeof(controlFeedback.message));
  portEXIT_CRITICAL(&controlFeedbackMux);
}

void cancelControlRequests() {
  ++controlSafetyEpoch;
  if (captureRequest.id[0]) {
    recordControlResult(captureRequest, "cancelled", "Calibration cancelled by stop.");
    strlcpy(postureCommandState, "cancelled", sizeof(postureCommandState));
    strlcpy(postureCommandMessage, "Calibration cancelled by stop.", sizeof(postureCommandMessage));
    captureRequest = {};
  }
  ControlRequest request;
  while (controlRequestQueue && xQueueReceive(controlRequestQueue, &request, 0) == pdTRUE) {
    if (!strcmp(request.action, "off")) recordControlResult(request, "accepted", "All four outputs are neutral on the ESP32.");
    else recordControlResult(request, "cancelled", "Cancelled by stop. Submit a fresh request.");
  }
  explicitHeightMotion = false;
  driveExpiresMs = 0;
  legTrackingGuard.reset();
}
