/** 将 JWT expiresIn 字符串转为秒数（支持 s/m/h/d） */
export function expiresInToSeconds(expiresIn: string): number {
  const match = /^(\d+)([smhd])?$/.exec(expiresIn.trim());
  if (!match) return 604800;
  const value = parseInt(match[1]!, 10);
  switch (match[2] ?? "s") {
    case "m":
      return value * 60;
    case "h":
      return value * 3600;
    case "d":
      return value * 86400;
    default:
      return value;
  }
}
