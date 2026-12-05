export function flattenPath(path: string, samples = 24): readonly (readonly [number, number])[] {
  const tokens = path.match(/[MCLZ]|-?\d+(?:\.\d+)?/g) ?? [];
  const points: [number, number][] = [];
  let index = 0;
  let current: [number, number] = [0, 0];
  const number = (): number => {
    const value = Number(tokens[index]);
    index += 1;
    return value;
  };
  while (index < tokens.length) {
    const command = tokens[index];
    index += 1;
    if (command === 'Z') continue;
    if (command === 'M' || command === 'L') {
      current = [number(), number()];
      points.push([...current]);
      continue;
    }
    if (command !== 'C') throw new Error(`unsupported path command ${command}`);
    const c1: [number, number] = [number(), number()];
    const c2: [number, number] = [number(), number()];
    const end: [number, number] = [number(), number()];
    const start = current;
    for (let step = 1; step <= samples; step += 1) {
      const t = step / samples;
      const u = 1 - t;
      points.push([
        u * u * u * start[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * end[0],
        u * u * u * start[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * end[1],
      ]);
    }
    current = end;
  }
  return points;
}
