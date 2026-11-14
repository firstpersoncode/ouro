import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_COMPOSE_VERSION,
  MIN_DOCKER_VERSION,
  detectOsVersion,
  isMacosKernelSupported,
  isVersionAtLeast,
} from "../src/cli/preflight.js";

test("version comparison accepts supported Docker and Compose versions", () => {
  assert.equal(isVersionAtLeast("27.4.0", MIN_DOCKER_VERSION), true);
  assert.equal(isVersionAtLeast("20.10.0", MIN_DOCKER_VERSION), true);
  assert.equal(isVersionAtLeast("v20.10.0", MIN_DOCKER_VERSION), true);
  assert.equal(isVersionAtLeast("20.9.0", MIN_DOCKER_VERSION), false);
  assert.equal(isVersionAtLeast("5.1.2", MIN_COMPOSE_VERSION), true);
  assert.equal(isVersionAtLeast("2.19.9", MIN_COMPOSE_VERSION), false);
});

test("version comparison handles malformed or missing versions", () => {
  assert.equal(isVersionAtLeast(null, MIN_DOCKER_VERSION), false);
  assert.equal(isVersionAtLeast("", MIN_DOCKER_VERSION), false);
  assert.equal(isVersionAtLeast("garbage", MIN_DOCKER_VERSION), false);
});

test("macOS support is judged on a concrete kernel version", () => {
  assert.equal(isMacosKernelSupported("21.0.0"), true);
  assert.equal(isMacosKernelSupported("24.0.0"), true);
  assert.equal(isMacosKernelSupported("20.6.0"), false);
  assert.equal(isMacosKernelSupported("garbage"), false);
});

test("OS version detection returns a non-empty version string", async () => {
  const info = await detectOsVersion();
  assert.equal(typeof info.version, "string");
  assert.ok(info.version.length > 0);
});
