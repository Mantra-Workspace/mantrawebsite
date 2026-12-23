// Which Discord roles belong to each step of a Mantra interview.
const TRAINING = 'In Training';
export const DEPARTMENTS = {
  staff: { role: 'Trial Staff Member', label: 'Staff' },
  moderator: { role: 'Trial Moderator', label: 'Moderation' },
};

/** The roles someone should have for their interview, and the ones to take away. */
export function rolesFor(status, department) {
  const trial = DEPARTMENTS[department].role;
  if (status === 'training' || status === 'waiting') return { give: [TRAINING, trial], take: [] };
  if (status === 'passed') return { give: [trial], take: [TRAINING] };
  return { give: [], take: [TRAINING, trial] };
}
