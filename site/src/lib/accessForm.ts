// The Request access form: the same limits the server enforces, checked first for quick feedback.
// The server still checks everything again. There is no field for any cloud credential.

export interface AccessValues {
  name: string;
  email: string;
  company: string;
  role: string;
  message: string;
}
export const EMPTY_ACCESS: AccessValues = { name: "", email: "", company: "", role: "", message: "" };

export const LIMITS = { name: 100, email: 254, company: 120, role: 80, message: 2000 } as const;
const EMAIL = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

const LABELS: Record<keyof AccessValues, string> = {
  name: "Name",
  email: "Work email",
  company: "Company",
  role: "Role",
  message: "Message",
};

/** One short message per field that is wrong. An empty object means the form can be sent. */
export function validateAccess(v: AccessValues): Partial<Record<keyof AccessValues, string>> {
  const errors: Partial<Record<keyof AccessValues, string>> = {};
  for (const key of Object.keys(LIMITS) as (keyof AccessValues)[]) {
    const value = v[key].trim();
    if (key !== "message" && value.length === 0) errors[key] = `${LABELS[key]} is required.`;
    else if (value.length > LIMITS[key]) errors[key] = `${LABELS[key]} must be at most ${LIMITS[key]} characters.`;
    else if (CONTROL.test(value)) errors[key] = `${LABELS[key]} must be plain text.`;
  }
  if (!errors.email && !EMAIL.test(v.email.trim())) errors.email = "Enter an email address such as name@company.com.";
  return errors;
}

/** What is sent to the server, trimmed. `website` is the hidden trap field: a person leaves it empty,
 *  and it is passed on as typed so the server can spot a script that filled it in. */
export function toRequestBody(v: AccessValues, website = "") {
  return {
    name: v.name.trim(),
    email: v.email.trim(),
    company: v.company.trim(),
    role: v.role.trim(),
    message: v.message.trim(),
    website,
  };
}
