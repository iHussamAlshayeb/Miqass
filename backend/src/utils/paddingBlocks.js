/**
 * "Padding Block": أوقات احتياط تُنشأ تلقائياً بعد الموعد الذي يتجاوز مدة الوقت الواحد
 * حتى لا يُحجز فوقه. ليست مواعيد حقيقية، فلا تظهر في أي قائمة، وتُحذف مع إلغاء موعدها.
 */
const Appointment = require("../models/Appointment");

const PADDING_BLOCK_NAME = "Padding Block";
const NOT_PADDING = { $ne: PADDING_BLOCK_NAME };

const timeToMinutes = (slot) => {
  const [hours, minutes] = String(slot || "").split(":").map(Number);
  return hours * 60 + minutes;
};
const minutesToTime = (value) => {
  const minutes = ((value % 1440) + 1440) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

/** أوقات الاحتياط التي تلي الموعد حسب مدته */
const paddingSlotsFor = (appointment, slotStep = 30) => {
  const step = Number(slotStep) || 30;
  const count = Math.max(1, Math.ceil((Number(appointment.totalDuration) || step) / step));
  const start = timeToMinutes(appointment.timeSlot);
  return Array.from({ length: count - 1 }, (_, index) => minutesToTime(start + step * (index + 1)));
};

/** يضيف شرط استبعاد أوقات الاحتياط لاستعلام مواعيد */
const excludePadding = (query) => {
  if (query.childName === undefined) return { ...query, childName: NOT_PADDING };
  return { ...query, $and: [...(query.$and || []), { childName: NOT_PADDING }] };
};

/** يحرر أوقات احتياط موعد أُلغي */
const releasePaddingBlocks = (appointment, slotStep, session) => {
  const slots = paddingSlotsFor(appointment, slotStep);
  if (!slots.length) return Promise.resolve({ deletedCount: 0 });
  const query = Appointment.deleteMany({
    tenantId: appointment.tenantId?._id || appointment.tenantId,
    barberId: appointment.barberId,
    date: appointment.date,
    timeSlot: { $in: slots },
    childName: PADDING_BLOCK_NAME,
    status: "Blocked",
  });
  return session ? query.session(session) : query;
};

/**
 * تنظيف لمرة عند التشغيل:
 * - أوقات احتياط حالتها "ملغي" (كانت تُلغى مع الموعد بدل حذفها) فتظهر كمواعيد ملغاة
 * - أوقات احتياط قادمة بقيت بعد إلغاء موعدها فتمنع الحجز في أوقات فارغة:
 *   تُحذف فقط إن لم يكن هناك موعد نشط لنفس الحلاق واليوم يغطيها
 */
const cleanupOrphanPaddingBlocks = async ({ slotStepByTenant } = {}) => {
  const cancelled = await Appointment.deleteMany({ childName: PADDING_BLOCK_NAME, status: { $ne: "Blocked" } });

  // تحميل متأخر لتفادي الاعتماد الدائري مع وحدات الحجز
  const { formatKsaDate } = require("../controllers/booking/helpers");
  const blocks = await Appointment.find({ childName: PADDING_BLOCK_NAME, status: "Blocked", date: { $gte: formatKsaDate() } })
    .select("tenantId barberId date timeSlot")
    .lean();
  if (!blocks.length) return { cancelled: cancelled.deletedCount, orphans: 0 };

  const groups = new Map();
  for (const block of blocks) {
    const key = `${block.tenantId}|${block.barberId}|${block.date}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(block);
  }

  const orphanIds = [];
  for (const [key, list] of groups) {
    const [tenantId, barberId, date] = key.split("|");
    const active = await Appointment.find({
      tenantId, barberId: barberId === "null" ? null : barberId, date,
      childName: NOT_PADDING,
      status: { $in: ["Pending_Payment", "Booked", "Completed"] },
    }).select("timeSlot totalDuration").lean();
    const step = slotStepByTenant?.get(String(tenantId)) || 30;
    const covered = new Set(active.flatMap((appointment) => paddingSlotsFor(appointment, step)));
    for (const block of list) if (!covered.has(block.timeSlot)) orphanIds.push(block._id);
  }
  if (orphanIds.length) await Appointment.deleteMany({ _id: { $in: orphanIds } });
  return { cancelled: cancelled.deletedCount, orphans: orphanIds.length };
};

module.exports = { PADDING_BLOCK_NAME, NOT_PADDING, paddingSlotsFor, excludePadding, releasePaddingBlocks, cleanupOrphanPaddingBlocks };
