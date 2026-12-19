#pragma once
#include <stdint.h>
#include <math.h>

namespace talos {
constexpr uint32_t idleProbeIntervalUs = 50000;
constexpr uint32_t readinessIntervalMs = 40;
constexpr uint32_t poseMinimumIntervalUs = 30000;
inline uint32_t poseIntervalUs(uint32_t frameBytes) {
  const uint32_t lineBudget = frameBytes * 110;
  return lineBudget > poseMinimumIntervalUs ? lineBudget : poseMinimumIntervalUs;
}
constexpr char firmwareId[] = "talos-control-v18-candidate";

enum class ImuFault : uint8_t { NONE, INIT, SAMPLES, MOTION, BIAS, GRAVITY, TIMEOUT };

inline const char *imuFaultName(ImuFault fault) {
  switch (fault) {
    case ImuFault::INIT: return "imu-init";
    case ImuFault::SAMPLES: return "imu-samples";
    case ImuFault::MOTION: return "imu-motion";
    case ImuFault::BIAS: return "imu-bias";
    case ImuFault::GRAVITY: return "imu-gravity";
    case ImuFault::TIMEOUT: return "imu-timeout";
    default: return "none";
  }
}

inline ImuFault calibrationFault(int valid, int required, const double sums[3],
                                 const double squares[3], double gravitySum) {
  if (valid <= 0 || valid < required * 0.95f) return ImuFault::SAMPLES;
  for (int axis = 0; axis < 3; ++axis) {
    const double mean = sums[axis] / valid;
    const double variance = squares[axis] / valid - mean * mean;
    if (!(variance < 0.64)) return ImuFault::MOTION;
    if (!(fabs(mean) < 15.0)) return ImuFault::BIAS;
  }
  return fabs(gravitySum / valid - 1.0) < 0.15 ? ImuFault::NONE : ImuFault::GRAVITY;
}

struct FieldHistory {
  uint32_t weak = 0, strong = 0, missing = 0, busErrors = 0;
  int lastWeakRaw = -1;

  void record(bool responded, uint8_t status, uint16_t raw) {
    if (!responded) { ++busErrors; return; }
    if (!(status & 0x20)) { ++missing; return; }
    if (status & 0x10) { ++weak; lastWeakRaw = raw; }
    if (status & 0x08) ++strong;
  }
};

class CaptureWindow {
 public:
  enum class Result { WAITING, FAILED, READY };
  Result sample(bool valid, float left, float right) {
    if (!valid || !isfinite(left) || !isfinite(right)) return Result::FAILED;
    if (samples_ == 0) { startLeft_ = left; startRight_ = right; }
    const float leftDelta = remainderf(left - startLeft_, 360.0f);
    const float rightDelta = remainderf(right - startRight_, 360.0f);
    if (fabsf(leftDelta) > 1.0f || fabsf(rightDelta) > 1.0f) return Result::FAILED;
    leftSum_ += leftDelta;
    rightSum_ += rightDelta;
    return ++samples_ == 60 ? Result::READY : Result::WAITING;
  }
  float left() const { return fmodf(360.0f + startLeft_ + leftSum_ / 60.0f, 360.0f); }
  float right() const { return fmodf(360.0f + startRight_ + rightSum_ / 60.0f, 360.0f); }
 private:
  unsigned samples_ = 0;
  float startLeft_ = 0, startRight_ = 0, leftSum_ = 0, rightSum_ = 0;
};

class SensorRetryCadence {
 public:
  bool due(uint32_t now, bool urgent) const {
    return urgent || !missing_ || now - attemptedUs_ >= idleProbeIntervalUs;
  }
  void record(uint32_t now, bool responded) { attemptedUs_ = now; missing_ = !responded; }
 private:
  uint32_t attemptedUs_ = 0;
  bool missing_ = false;
};

inline uint32_t nextSampleDeadline(uint32_t previous, uint32_t now, uint32_t period) {
  return now - previous >= period ? now + period : previous + period;
}

class StatusPushSchedule {
 public:
  bool ackDue(uint32_t now, uint32_t revision) const {
    return revision != delivered_ && (!failed_ || now - lastAttemptMs_ >= 250);
  }
  bool due(uint32_t now, uint32_t revision, uint32_t interval) const {
    if (!attempted_) return true;
    const uint32_t elapsed = now - lastAttemptMs_;
    return elapsed >= interval || ackDue(now, revision);
  }
  void complete(uint32_t now, uint32_t sent, bool success) {
    attempted_ = true;
    lastAttemptMs_ = now;
    failed_ = !success;
    if (success) delivered_ = sent;
  }
 private:
  uint32_t lastAttemptMs_ = 0, delivered_ = 0;
  bool attempted_ = false, failed_ = false;
};

inline bool freshDeadline(uint32_t now, uint32_t deadline) {
  const int32_t remaining = static_cast<int32_t>(deadline - now);
  return remaining > 0 && remaining <= 10000;
}

inline bool validSession(uint32_t requestBoot, uint32_t boot, uint32_t requestEpoch, uint32_t epoch) {
  return requestBoot == boot && requestEpoch == epoch;
}

class SequenceGate {
 public:
  bool accept(uint64_t sequence) {
    if (sequence == 0 || sequence <= last_) return false;
    last_ = sequence;
    return true;
  }
 private:
  uint64_t last_ = 0;
};

class DurationGate {
 public:
  bool update(uint32_t now, bool condition, uint32_t duration) {
    if (!condition) { active_ = false; return false; }
    if (!active_) { active_ = true; since_ = now; }
    return static_cast<uint32_t>(now - since_) >= duration;
  }
  uint32_t elapsed(uint32_t now) const { return active_ ? now - since_ : 0; }
  void reset() { active_ = false; }
 private:
  bool active_ = false;
  uint32_t since_ = 0;
};

enum class TrackingFault { NONE, INVALID, ERROR, SATURATION };
constexpr uint32_t settleRequiredMs = 1200;
constexpr float settleMaxErrorDeg = 1.5f;
constexpr float settleMaxVelocityDps = 3.0f;
class TrackingGuard {
 public:
  TrackingFault update(uint32_t now, bool enabled, float error, float velocity,
                       bool saturated, bool moving) {
    if (!enabled) { reset(); return TrackingFault::NONE; }
    if (!isfinite(error) || !isfinite(velocity)) {
      reset();
      return TrackingFault::INVALID;
    }
    settled = settled_.update(now, error <= settleMaxErrorDeg && velocity <= settleMaxVelocityDps &&
        !moving, settleRequiredMs);
    progressMs = settled ? settleRequiredMs : settled_.elapsed(now);
    if (error_.update(now, error > 3.0f, 1500)) return TrackingFault::ERROR;
    if (saturation_.update(now, saturated && error > 2.5f, 1500))
      return TrackingFault::SATURATION;
    return TrackingFault::NONE;
  }
  void reset() {
    settled = false;
    progressMs = 0;
    settled_.reset(); error_.reset(); saturation_.reset();
  }
  bool settled = false;
  uint32_t progressMs = 0;
 private:
  DurationGate settled_, error_, saturation_;
};
}
