// The words on the public pages that carry claims. Kept as data so tests can guard the honesty rules:
// no invented customers or numbers, and nothing that says the AWS scanner is live (it is not built yet).

export const HERO = {
  title: "Your AWS was built by hand.",
  promise: "Turn it into Terraform you can read, review and adopt.",
  assurance: "Read-only. A person approves everything. We never change your account.",
  audience: "For teams whose AWS setup was clicked together in the console, with no Infrastructure as Code.",
};

export const PROOF_POINTS = [
  {
    title: "Your setup, as code",
    body: "You get Terraform that describes your setup as it is, with import blocks so Terraform adopts what already exists.",
  },
  {
    title: "Nothing is invented",
    body: "Fixed templates write the code from your data. When a required value is missing, the resource is listed as a gap instead of guessed.",
  },
  {
    title: "Reusable modules are next",
    body: "The goal is to find the parts of a setup that repeat and turn them into modules a team can reuse. This is not built yet.",
  },
] as const;

export const HOW_STEPS = [
  { title: "Choose a source", now: true, body: "Today: the invented sample estate, or a JSON estate file you upload, checked as soon as you choose it. Later: a read-only AWS role in your own account." },
  { title: "Run a scan", now: true, body: "The scan runs in the background and shows its progress stage by stage." },
  { title: "Review the Terraform", now: true, body: "Current and proposed code for each layer, the diff between them, the apply order, and the gaps where data was missing." },
  { title: "A person approves", now: true, body: "You read the code, run plan yourself, and decide. The tool never runs plan or apply and never changes your account." },
] as const;

export const FAQ: readonly { q: string; a: string }[] = [
  {
    q: "Is the AWS scanner live?",
    a: "No. Today the tool reads the invented sample estate or an estate file you upload. A scanner that reads a real AWS account is not built yet. Connecting AWS is shown in the app as coming soon.",
  },
  {
    q: "Will it change my AWS account?",
    a: "No. It reads and writes files. It never runs plan or apply, and nothing it produces is applied for you.",
  },
  {
    q: "Do you need my AWS access keys?",
    a: "No, and there is no field for them anywhere. When the scanner exists it will use a read-only role that you create in your own account, with a unique External ID, so there are no keys to hand over.",
  },
  {
    q: "Does AI write the Terraform?",
    a: "No. Fixed templates write it from the values in your data. No language model is involved today.",
  },
  {
    q: "Does it write reusable modules?",
    a: "Not yet. Today each resource gets its own block, in one folder per layer. Finding the parts that repeat and turning them into reusable modules is what we are working on now. It is not built yet.",
  },
  {
    q: "What Terraform does it write?",
    a: "Security groups, S3 buckets and EC2 instances so far. Other types are listed as gaps. If required data is missing, such as an image ID for an instance, that resource is skipped and reported. A value is never invented.",
  },
  {
    q: "Can I try it?",
    a: "Access to the app is by request while it is in development.",
  },
] as const;

export const SECURITY = {
  never: [
    "Your AWS access keys or secret keys. There is no field for them anywhere.",
    "Passwords or session tokens.",
    "Changes to your account. Nothing here applies Terraform.",
  ],
  planned: [
    "You review the exact read-only policy.",
    "You deploy a template in your own account. It creates a role that trusts this service only when it presents your unique External ID.",
    "You paste the role's ARN. We test it with a role assumption.",
    "Scans use temporary credentials that are never stored.",
  ],
  storedToday: [
    "An estate file you upload is checked, then kept so a scan can use it. If no scan uses it, it is deleted once it is more than a day old, and that cleanup runs when the next scan starts.",
    "A scan's resources and generated Terraform stay on the server that runs the app. There is no delete button yet, and no sign-in yet.",
    "What you type in the Request access form: name, work email, company, role and message.",
  ],
};

export const DRAFT_NOTICE = "Draft. Not legal advice. To be reviewed by a lawyer before launch.";

export const PRIVACY = [
  { h: "What we collect today", p: "The Request access form (name, work email, company, role, message). Estate files you upload and the scan results made from them. Nothing else is collected on purpose." },
  { h: "Cookies and tracking", p: "This site sets no cookies and runs no analytics or advertising tools today. If that changes, this page will change first." },
  { h: "What we do not collect", p: "AWS access keys, passwords or session tokens. Please do not paste any into the message box." },
  { h: "How long we keep it", p: "Uploaded estate files that no scan used are deleted once they are more than a day old (the cleanup runs when the next scan starts). Scan results and access requests are kept until a deletion tool exists. Retention periods and storage location are still to be decided." },
  { h: "Your choices", p: "There is no sign-in yet, so there is no self-service account. Until there is, a request to delete your data can only be handled by hand." },
];

export const TERMS = [
  { h: "What this is", p: "A development preview. It runs on invented sample data and on files you upload. It does not yet scan a real cloud account." },
  { h: "Generated Terraform", p: "Generated code is a starting point. Read it and run plan yourself before applying anything. You are responsible for what you apply." },
  { h: "No warranty", p: "The preview is provided as it is. Generated code can be incomplete or wrong." },
  { h: "Still to be written", p: "Ownership of results, acceptable use, liability and governing law will be added with legal review before any launch." },
];
