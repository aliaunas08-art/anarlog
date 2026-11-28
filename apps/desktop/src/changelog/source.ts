import { PROJECT_REPO } from "~/shared/project-links";

export function changelogUrl(version: string): string | null {
  if (/^\d+\.\d+\.\d+-nightly\.\d+$/.test(version)) {
    return `https://api.github.com/repos/${PROJECT_REPO}/releases/tags/desktop_nightly_v${version}`;
  }
  if (/^\d+\.\d+\.\d+$/.test(version)) {
    return `https://raw.githubusercontent.com/${PROJECT_REPO}/main/packages/changelog/content/desktop/${version}.md`;
  }
  return null;
}
