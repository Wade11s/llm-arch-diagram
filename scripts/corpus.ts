import { resolve } from 'node:path';

type Option = (name: string, fallback: string) => string;

/**
 * The evidence repository that holds `reproduction/` and `images/`.
 *
 * It is not part of this package. `--corpus <dir>` or `LLM_ARCH_CORPUS` names
 * it; the default is the sibling checkout this package was extracted from.
 */
export function corpusRoot(option: Option, packageRoot: string): string {
  const sibling = resolve(packageRoot, '..', 'llm-arch-reproduction');
  return resolve(option('--corpus', process.env.LLM_ARCH_CORPUS ?? sibling));
}
