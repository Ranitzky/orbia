export interface Quicklink {
  id: string;
  name: string;
  code: string;
  url: string;
}

export const queryPlaceholder = "%s";

export function validQuicklinkTemplate(template: string) {
  const authority = /^https?:\/\/[^/?#\\]+[/?#]/.exec(template);
  const placeholder = template.indexOf(queryPlaceholder);
  if (!authority || placeholder < authority[0].length || placeholder !== template.lastIndexOf(queryPlaceholder)) return false;
  try {
    const url = new URL(template.replace(queryPlaceholder, "xx"));
    return !url.username && !url.password;
  } catch {
    return false;
  }
}
