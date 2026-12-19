#include "../src/ControlSafety.h"
#include <cassert>
#include <iostream>
#include <limits>

int main() {
  using talos::ImuFault;
  double sums[3] = {}, squares[3] = {};
  assert(talos::calibrationFault(0, 700, sums, squares, 0) == ImuFault::SAMPLES);
  assert(talos::calibrationFault(664, 700, sums, squares, 664) == ImuFault::SAMPLES);
  assert(talos::calibrationFault(665, 700, sums, squares, 665) == ImuFault::NONE);
  assert(talos::calibrationFault(700, 700, sums, squares, 590) == ImuFault::GRAVITY);
  assert(talos::calibrationFault(700, 700, sums, squares, NAN) == ImuFault::GRAVITY);
  squares[2] = 700;
  assert(talos::calibrationFault(700, 700, sums, squares, 700) == ImuFault::MOTION);
  sums[2] = 10500;
  squares[2] = 157500;
  assert(talos::calibrationFault(700, 700, sums, squares, 700) == ImuFault::BIAS);
  talos::FieldHistory leftField, rightField;
  leftField.record(true, 0x33, 3662);
  leftField.record(true, 0x27, 3616);
  rightField.record(true, 0x37, 625);
  rightField.record(true, 0x28, 654);
  rightField.record(true, 0, 0);
  rightField.record(false, 0, 0);
  assert(leftField.weak == 1 && leftField.lastWeakRaw == 3662 && !leftField.busErrors);
  assert(rightField.weak == 1 && rightField.lastWeakRaw == 625 && rightField.strong == 1);
  assert(rightField.missing == 1 && rightField.busErrors == 1);
  std::cout << "PASS: V18 IMU calibration reasons and independent field histories\n";
  using CaptureResult = talos::CaptureWindow::Result;
  talos::CaptureWindow stablePose, weakPose, movingPose;
  for (unsigned index = 0; index < 60; ++index) {
    const auto result = stablePose.sample(true, index % 2 == 0 ? 359.8f : 0.2f, 40.0f);
    assert(result == (index == 59 ? CaptureResult::READY : CaptureResult::WAITING));
  }
  assert(fabsf(remainderf(stablePose.left(), 360.0f)) < 0.001f);
  assert(fabsf(stablePose.right() - 40.0f) < 0.001f);
  assert(weakPose.sample(false, 20.0f, 40.0f) == CaptureResult::FAILED);
  assert(movingPose.sample(true, 20.0f, 40.0f) == CaptureResult::WAITING);
  assert(movingPose.sample(true, 20.0f, 38.9f) == CaptureResult::FAILED);
  std::cout << "PASS: 60 consecutive valid hip samples, wrap, weak field and motion rejection\n";
  talos::SensorRetryCadence healthy, idleMissing, activeMissing, leftMissing, rightMissing, weakField;
  unsigned healthyImu = 0, missingImu = 0, activeImu = 0, absentLegs = 0, weakReads = 0;
  for (uint32_t now = 0; now < 1000000; now += 2000) {
    if (healthy.due(now, false)) { healthy.record(now, true); ++healthyImu; }
    if (idleMissing.due(now, false)) { idleMissing.record(now, false); ++missingImu; }
    if (activeMissing.due(now, true)) { activeMissing.record(now, false); ++activeImu; }
    if (now % 10000 == 0) {
      for (auto* sensor : {&leftMissing, &rightMissing}) {
        if (sensor->due(now, false)) { sensor->record(now, false); ++absentLegs; }
      }
      if (weakField.due(now, false)) { weakField.record(now, true); ++weakReads; }
    }
  }
  assert(healthyImu == 500 && activeImu == 500 && missingImu == 20 && absentLegs == 40 && weakReads == 100);
  idleMissing.record(0xfffffff0U, false);
  assert(!idleMissing.due(49983, false) && idleMissing.due(49984, false));
  assert(idleMissing.due(1, true));
  idleMissing.record(49984, true);
  assert(idleMissing.due(51984, false));
  assert(talos::nextSampleDeadline(10000, 10100, 2000) == 12000);
  assert(talos::nextSampleDeadline(10000, 14000, 2000) == 16000);
  assert(talos::nextSampleDeadline(0xfffffff0U, 10, 2000) == 1984);
  talos::StatusPushSchedule status;
  assert(status.due(0, 0, 1500));
  status.complete(0, 0, true);
  assert(!status.due(1499, 0, 1500) && status.due(1500, 0, 1500));
  assert(status.ackDue(1, 1) && status.due(1, 1, 1500));
  status.complete(10, 1, false);
  assert(!status.due(259, 1, 1500) && status.due(260, 1, 1500));
  status.complete(275, 1, true);
  assert(!status.due(276, 1, 1500) && status.due(276, 2, 1500));
  status.complete(0xfffffff0U, 2, false);
  assert(!status.due(233, 2, 1500) && status.due(234, 2, 1500));
  std::cout << "PASS: ideal one-second schedule: healthy IMU 500, responsive encoder 100, all buses absent/disarmed 60 total probes; active bypass, timer wrap, no catch-up burst, prompt ACK and retry backoff\n";
  assert(talos::freshDeadline(100, 101));
  assert(!talos::freshDeadline(100, 100));
  assert(!talos::freshDeadline(100, 99));
  assert(!talos::freshDeadline(100, 10101));
  assert(talos::freshDeadline(0xfffffff0U, 40));
  assert(talos::validSession(42, 42, 3, 3));
  assert(!talos::validSession(41, 42, 3, 3));
  assert(!talos::validSession(42, 42, 2, 3));
  talos::SequenceGate sequence;
  assert(!sequence.accept(0));
  assert(sequence.accept(100));
  assert(!sequence.accept(100));
  assert(!sequence.accept(99));
  assert(sequence.accept(101));
  assert(talos::poseIntervalUs(220) == 30000);
  for (uint32_t length = 1; length < 384; ++length) {
    assert(uint64_t(length) * 10000000 <= uint64_t(talos::poseIntervalUs(length)) * 92160);
  }
  talos::TrackingGuard guard;
  using Fault = talos::TrackingFault;
  assert(guard.update(0, true, 0.5f, 0, false, false) == Fault::NONE);
  guard.update(1199, true, 0.5f, 0, false, false);
  assert(!guard.settled && guard.progressMs == 1199);
  guard.update(1200, true, 0.5f, 0, false, false);
  assert(guard.settled && guard.progressMs == talos::settleRequiredMs);
  guard.update(1201, true, 0.5f, 0, false, true);
  assert(!guard.settled && !guard.progressMs);
  guard.update(UINT32_MAX - 599, true, 1.5f, 3.0f, false, false);
  guard.update(600, true, 1.5f, 3.0f, false, false);
  assert(guard.settled && guard.progressMs == 1200);
  guard.update(620, true, 1.5f, 3.01f, false, false);
  assert(!guard.settled && !guard.progressMs);
  guard.update(900, true, 0, 0, false, false);
  guard.update(995, true, 1.51f, 0, false, false);
  assert(!guard.settled && !guard.progressMs);
  guard.update(2000, true, 4, 0, false, false);
  assert(guard.update(3499, true, 4, 0, false, false) == Fault::NONE);
  assert(guard.update(3500, true, 4, 0, false, false) == Fault::ERROR);
  guard.reset();
  guard.update(0, true, 2.8f, 0, true, false);
  assert(guard.update(1500, true, 2.8f, 0, true, false) == Fault::SATURATION);
  guard.reset();
  guard.update(0, true, 4, 0, false, false);
  guard.update(1400, true, 0, 0, false, false);
  assert(guard.update(1500, true, 4, 0, false, false) == Fault::NONE);
  guard.reset();
  guard.update(0xfffffff0U, true, 4, 0, false, false);
  assert(guard.update(1484, true, 4, 0, false, false) == Fault::ERROR);
  assert(guard.update(1600, false, 99, 99, true, true) == Fault::NONE);
  assert(!guard.settled);
  assert(guard.update(1700, true, std::numeric_limits<float>::quiet_NaN(), 0, false, false) == Fault::INVALID);
  std::cout << "PASS: deadlines, reboot/stop epoch, duplicate/reordered requests, settling, tracking, saturation, reset and uptime wrap\n";
}
