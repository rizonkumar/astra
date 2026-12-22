/** An open pull request, for the picker. */
export interface PullSummary {
  number: number;
  title: string;
  url: string;
  author: string | null;
}

/** The first message of a thread that reviews a pull request. */
export const pullReviewPrompt = (pull: PullSummary) =>
  `Review pull request #${pull.number}: ${pull.title}\n\n${pull.url}`;
