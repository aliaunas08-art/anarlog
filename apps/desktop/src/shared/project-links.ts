// Where in-app help, docs and feedback links go. Timbre has no website of
// its own yet, so everything points at the project's GitHub repository.
// Change these here; nothing else in the app hardcodes a project address.
export const PROJECT_REPO = "aliaunas08-art/anarlog";
export const PROJECT_REPO_URL = `https://github.com/${PROJECT_REPO}`;

// The docs live in the repo's docs/ folder on the Timbre branch.
const DOCS_BRANCH = "prototype";

export const PROJECT_DOCS_URL = `${PROJECT_REPO_URL}/tree/${DOCS_BRANCH}/docs`;
export const PROJECT_FEEDBACK_URL = `${PROJECT_REPO_URL}/issues`;

/** Link to one page of the docs, e.g. projectDocUrl("calendar.mdx", "google-calendar"). */
export function projectDocUrl(page: string, anchor?: string): string {
  const url = `${PROJECT_REPO_URL}/blob/${DOCS_BRANCH}/docs/${page}`;
  return anchor ? `${url}#${anchor}` : url;
}
