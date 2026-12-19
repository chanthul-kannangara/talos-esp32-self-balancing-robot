#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

#if defined(TALOS_REQUIRE_DEVICE_AUTH) && __has_include("TalosDeviceIdentity.h")
#include "TalosDeviceIdentity.h"
#else
namespace deviceIdentity {
constexpr char apiKey[] = "";
constexpr char email[] = "";
constexpr char password[] = "";
}
#endif

extern const uint8_t talosCertificates[] asm("_binary_x509_crt_bundle_start");

namespace talos {
inline void configureCloud(WiFiClientSecure &client, HTTPClient &http) {
  client.setCACertBundle(talosCertificates);
  client.setHandshakeTimeout(5);
  http.setConnectTimeout(1800);
  http.setTimeout(2200);
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
}

class CloudSession {
 public:
#ifdef TALOS_REQUIRE_DEVICE_AUTH
  static constexpr bool requiresLogin = true;
#else
  static constexpr bool requiresLogin = false;
#endif

  bool ready() {
    if (!requiresLogin) return true;
    const uint32_t now = millis();
    if (token_.length() && now - signedIn_ < lifetime_) return true;
    if (attempted_ && now - lastAttempt_ < 60000) return false;
    lastAttempt_ = now;
    attempted_ = true;
    if (!deviceIdentity::apiKey[0] || !deviceIdentity::email[0] || !deviceIdentity::password[0]) {
      Serial.println("Cloud locked: dedicated device identity not configured.");
      return false;
    }
    token_.clear();
    WiFiClientSecure client;
    HTTPClient http;
    configureCloud(client, http);
    const String endpoint = String("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=") +
        deviceIdentity::apiKey;
    if (!http.begin(client, endpoint)) return false;
    http.addHeader("Content-Type", "application/json");
    JsonDocument request;
    request["email"] = deviceIdentity::email;
    request["password"] = deviceIdentity::password;
    request["returnSecureToken"] = true;
    String body;
    serializeJson(request, body);
    const int code = http.POST(body);
    body.clear();
    if (code != HTTP_CODE_OK) {
      Serial.printf("Device authentication unavailable (%d). Retrying in one minute.\n", code);
      http.end();
      return false;
    }
    JsonDocument response;
    JsonDocument filter;
    filter["idToken"] = true;
    filter["expiresIn"] = true;
    const auto error = deserializeJson(response, http.getString(), DeserializationOption::Filter(filter));
    http.end();
    if (error) return false;
    const long seconds = response["expiresIn"].as<String>().toInt();
    if (seconds <= 90 || seconds > 86400) return false;
    token_ = response["idToken"] | "";
    signedIn_ = now;
    lifetime_ = (seconds - 60) * 1000UL;
    return token_.length() > 0;
  }

  String url(const char *host, const char *path) const {
    String target = String(host) + "/" + path + ".json";
    if (requiresLogin) target += "?auth=" + token_;
    return target;
  }

  void handleResponse(int code) {
    if (requiresLogin && (code == HTTP_CODE_UNAUTHORIZED || code == HTTP_CODE_FORBIDDEN)) {
      token_.clear();
      lastAttempt_ = millis();
      Serial.println("Cloud locked: check device role and rules.");
    }
  }

 private:
  String token_;
  uint32_t signedIn_ = 0, lifetime_ = 0, lastAttempt_ = 0;
  bool attempted_ = false;
};
}
