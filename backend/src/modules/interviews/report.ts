interface ScoredAnswer {
  question: string;
  score: number;
  feedback: string | null;
}

const VERDICTS: [minimum: number, verdict: string][] = [
  [8, "Strongly Recommend"],
  [6.5, "Recommend"],
  [5, "Consider"],
];

const average = (scores: number[]) => Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10;
const shorten = (text: string) => (text.length > 90 ? `${text.slice(0, 87)}...` : text);

/** The final report, built from the per-answer scores and feedback, so finishing an interview costs no AI call. */
export function buildReport(answers: ScoredAnswer[]): { summary: string; recommendation: string } {
  const overall = average(answers.map((a) => a.score));
  const best = answers.reduce((top, a) => (a.score > top.score ? a : top));
  const worst = answers.reduce((low, a) => (a.score < low.score ? a : low));
  const half = Math.floor(answers.length / 2);
  const change = average(answers.slice(-half).map((a) => a.score)) - average(answers.slice(0, half).map((a) => a.score));
  const trend = change >= 1.5 ? "improved as the interview went on" : change <= -1.5 ? "dropped towards the end" : "stayed fairly steady";

  const lines = [`Averaged ${overall}/10 over ${answers.length} questions, and scores ${trend}.`];
  if (best !== worst) {
    lines.push(`Strongest (${best.score}/10): "${shorten(best.question)}"${best.feedback ? ` ${best.feedback}` : ""}`);
    lines.push(`Weakest (${worst.score}/10): "${shorten(worst.question)}"${worst.feedback ? ` ${worst.feedback}` : ""}`);
  }
  const verdict = VERDICTS.find(([minimum]) => overall >= minimum)?.[1] ?? "Do Not Recommend";
  return {
    summary: lines.join(" "),
    recommendation: `${verdict} — based on an average AI score of ${overall}/10. Read the answers before deciding.`,
  };
}
