# Project decisions

- Follow the [feature workflow](CONTRIBUTING.md#feature-workflow): verify locally,
  merge into shared `test`, confirm deployment with Wrangler, run a quick deployed
  happy-path check, then open the feature-to-`main` PR. Never merge shared `test`
  into a feature branch. Include local results and the deployed check in the PR.
- Paid Cloudflare services require user approval.
- Design participant flows for phones. Admins may also use laptops.
- Use the [shared test admin](README.md#shared-test-admin) for deployed admin
  checks. Preserve that account after verification.
- Follow [frontend conventions](docs/frontend.md): React Router navigation, shared
  shadcn/ui and Tailwind controls, persistent background state, and populated
  phone/laptop review.
- Use [frontend-design](.agents/skills/frontend-design/SKILL.md) for UI copy.
- Apply [unslop](.agents/skills/unslop/SKILL.md) to documentation and replies.

Keep this file limited to lasting, non-obvious decisions. Follow the current
phase and scope in [project status](docs/project-status.md).

## Contribution philosophy

For a thread focused on one task, finish by opening a PR ready for human review
and linking it in the final reply. Local changes alone do not complete the task.

Most human reviewers will not read the code. Agents own code and documentation
quality. Keep both simple, readable, and minimal. Document only what cannot be
inferred from the code. Do not record every small decision.

Make testing and verification evidence easy for humans to review in each PR.
UI changes must include screenshots from deployed test in the PR showing affected
screens on phones and, where supported, laptops. Upload review media as GitHub
PR attachments; keep generated captures out of Git.
Keep PR descriptions brief. Use at most three short Changes bullets about
user-visible behavior. Verification should list observed actions and results,
with deployed screenshots close to the claims. Use one idea per sentence or
bullet, short enough for one line in a normal desktop PR view. Omit test counts,
agent/model details, review history, commit hashes, Worker/deployment IDs, and
fixture cleanup logs. Keep technical verification records outside the PR body.
Follow the [PR description guide](docs/pull-request-descriptions.md).

Show only material verification limitations. A PR marked ready for
human review must be safe to merge. Resolve failing checks and known issues
before requesting review.
