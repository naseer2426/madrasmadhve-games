# Pull request descriptions

Help reviewers see at a glance that the change works. Prefer images and videos
to prose. Keep text short and use small bullet points when details are needed.

Use this order:

## Feature

Use `## Feature` for new functionality or `## Issue` for a bug fix. Choose one
heading to match the change.

Start with one succinct description of the problem or feature. State the
user-visible behavior the PR needs to fix or add.

## Changes

Use at most three short bullets about user-visible behavior. Leave implementation
details in the code unless they explain a tradeoff the reviewer needs to decide.
Use one idea per sentence or bullet. Aim for about 80 characters so each fits on
one line in a normal desktop PR view. Cut detail before splitting it into more
bullets.

## Verification

Show observed actions and results from browser verification. Use short bullets
with one idea each. Put screenshots close to the claims they support. Do not
recount the testing process or list every regression case.

- Embed screenshots for visible results. Show before and after when comparison
  makes the fix clearer. Include phone and laptop views where supported.
- Use short videos for interactions or sequences that a still image cannot prove.
- Caption each image or video with the action or state checked and its result.
  Include the device or viewport when it matters.
- For changes without a visible interface, show observed results such as actual
  API responses or service behavior. Remove secrets and personal data.
- Distinguish thorough local verification from the quick deployed happy-path
  check. Do not repeat the local regression suite on the deployed app.
- State material limits, such as mocked services or browsers not checked.

For runtime changes, passing builds, unit tests, and code checks are required.
Keep their commands, counts, and passing results out of the description. CI
already reports them. Omit agent/model details, review history, commit hashes,
Worker versions, deployment IDs, and fixture cleanup logs. Keep these in separate
verification records when needed. Verification must show the feature working.

For documentation changes, link to the rendered document and check its links
and consistency with the contribution instructions. Do not invent runtime
verification for a change that has no runtime behavior.

## Review media

Keep screenshots and recordings used only for review out of Git. Capture them in
ignored `.artifacts/review/`, then upload them directly to the PR. Product assets
that the application actually uses still belong in the repository.

GitHub CLI can upload media and replace local Markdown image references with
GitHub-hosted attachment URLs:

```sh
gh pr edit PR_NUMBER --body-file /tmp/pr-body.md \
  --attach .artifacts/review/users-mobile.png \
  --attach .artifacts/review/users-desktop.png
```

Use those same local paths in the body, for example
`![Phone directory](.artifacts/review/users-mobile.png)`. Repeat `--attach` for
additional images or videos. Uploads through the GitHub PR editor work too.
See [GitHub CLI attachments](https://docs.github.com/en/github-cli/github-cli/attaching-files-with-github-cli).

For evidence captured by an Actions workflow, an artifact with a short retention
period is another option. Link the artifact and its expiry in the PR. Deployed
app evidence remains required; local CI screenshots do not replace it. Keep
technical verification records outside the PR body and generated media out of Git.
