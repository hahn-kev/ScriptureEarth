// The dump's autonym field is free text: one or more names separated by commas, each with an
// optional romanization in parentheses, e.g. "кыргыз тили (Kyrgyz tili), кыргызча (Kyrgyzcha)".
/** First native name for a card title, or '' when there is none or it is the English name again. */
export function cardAutonym(autonym: string | null | undefined, eng: string): string {
  const first = (autonym ?? '').replace(/\s*\([^()]*\)/g, '').split(',')[0].trim();
  return first.toLowerCase() === eng.toLowerCase() ? '' : first;
}
