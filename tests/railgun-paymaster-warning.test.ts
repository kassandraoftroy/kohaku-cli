import assert from "node:assert/strict";
import { test } from "node:test";

import {
  RAILGUN_PAYMASTER_WARNING,
  warnRailgunPaymaster,
} from "../src/utils/railgun-paymaster-warning.js";

test("the Railgun paymaster warning stays off stdout in non-interactive mode", (t) => {
  const stderr = t.mock.method(console, "error", () => {});
  const stdout = t.mock.method(process.stdout, "write", () => true);
  warnRailgunPaymaster(true);
  stdout.mock.restore();

  assert.equal(stdout.mock.callCount(), 0);
  assert.deepEqual(stderr.mock.calls.map((call) => call.arguments), [[RAILGUN_PAYMASTER_WARNING]]);
});

test("the Railgun paymaster warning is shown in interactive mode", (t) => {
  const stdout = t.mock.method(process.stdout, "write", () => true);
  warnRailgunPaymaster(false);
  stdout.mock.restore();

  const shown = stdout.mock.calls.map((call) => String(call.arguments[0])).join("");
  assert.ok(shown.includes(RAILGUN_PAYMASTER_WARNING));
});
