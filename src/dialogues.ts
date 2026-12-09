export function parseDialogues(source: string): string[] {
  const dialogues: string[] = [];
  let bulletIndent: number | undefined;
  for (const line of source.split(/\r?\n/)) {
    const bullet = line.match(/^([ \t]*)[-*+](?:[ \t]+(.*))?$/);
    if (bullet && (bulletIndent === undefined || bullet[1].length <= bulletIndent)) {
      bulletIndent = bullet[1].length;
      dialogues.push(bullet[2] ?? '');
    } else if (dialogues.length) dialogues[dialogues.length - 1] += '\n' + line.trim();
    else if (line.trim()) dialogues.push(line.trim());
  }
  return dialogues.map(line => line.trim()).filter(Boolean);
}

export function formatDialogues(dialogues: string[]): string {
  return dialogues.filter(line => line.trim()).map(line => '- ' + line.replace(/\n/g, '\n  ')).join('\n');
}
