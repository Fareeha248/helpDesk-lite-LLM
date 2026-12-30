const PRIORITY_HOURS = {
  High: 4,
  Medium: 24,
  Low: 48,
};

function calculateDueAt(priority, baseDate = new Date()) {
  const hours = PRIORITY_HOURS[priority] ?? PRIORITY_HOURS.Medium;
  return new Date(baseDate.getTime() + hours * 60 * 60 * 1000);
}

module.exports = { PRIORITY_HOURS, calculateDueAt };