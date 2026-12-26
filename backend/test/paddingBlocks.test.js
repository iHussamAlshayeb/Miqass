const test = require("node:test");
const assert = require("node:assert/strict");
const { paddingSlotsFor, excludePadding, NOT_PADDING } = require("../src/utils/paddingBlocks");

test("padding slots follow the appointment duration, including across midnight", () => {
  assert.deepEqual(paddingSlotsFor({ timeSlot: "10:00", totalDuration: 60 }, 30), ["10:30"]);
  assert.deepEqual(paddingSlotsFor({ timeSlot: "10:00", totalDuration: 75 }, 30), ["10:30", "11:00"]);
  assert.deepEqual(paddingSlotsFor({ timeSlot: "10:00", totalDuration: 30 }, 30), []);
  assert.deepEqual(paddingSlotsFor({ timeSlot: "23:30", totalDuration: 60 }, 30), ["00:00"]);
  assert.deepEqual(paddingSlotsFor({ timeSlot: "10:00" }, 15), []);
});

test("excludePadding keeps existing name filters", () => {
  assert.deepEqual(excludePadding({ tenantId: "t" }), { tenantId: "t", childName: NOT_PADDING });
  const withName = excludePadding({ tenantId: "t", childName: /سعد/ });
  assert.ok(withName.childName instanceof RegExp);
  assert.deepEqual(withName.$and, [{ childName: NOT_PADDING }]);
});

test("today's appointments in the dashboard leave padding blocks out", async () => {
  const Appointment = require("../src/models/Appointment");
  const { getBarberAppointments } = require("../src/controllers/barberController");
  const original = Appointment.find;
  let captured;
  Appointment.find = (query) => { captured = query; return { populate() { return this; }, lean: async () => [] }; };
  try {
    const res = { status() { return this; }, json(body) { this.body = body; return this; } };
    await getBarberAppointments({ tenantId: "t1", query: { date: "2026-12-26" } }, res);
    assert.deepEqual(captured.childName, { $ne: "Padding Block" });
    assert.deepEqual(res.body, { appointments: [] });
  } finally {
    Appointment.find = original;
  }
});
