const ALLOWED_TRANSITIONS = {
  Open: ['In Progress', 'Resolved'],
  'In Progress': ['Waiting on Requester', 'Open', 'Resolved'],
  'Waiting on Requester': ['In Progress', 'Resolved'],
  Resolved: ['Closed', 'In Progress'],
  Closed: [],
};

function isValidTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return true;
  const allowed = ALLOWED_TRANSITIONS[fromStatus] || [];
  return allowed.includes(toStatus);
}

module.exports = { ALLOWED_TRANSITIONS, isValidTransition };