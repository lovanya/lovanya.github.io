/**
 * 构建元信息 —— 在构建时生成，用于版本追踪与线上验证
 *
 * - BUILD_SHA   : git 短 SHA（非 git 环境回退为 'dev'）
 * - BUILD_TIME  : 构建时间（ISO 8601）
 * - BUILD_VERSION: 自增版本号 = SHA + 构建时间戳，每次构建都会变
 *
 * 由 BaseLayout.astro 在服务端渲染时消费，写入 <head> 的 meta 标签，
 * 方便线上核对「部署的到底是哪一次构建」。
 */
import { execSync } from 'node:child_process';

function getSha(): string {
  try {
    return execSync('git rev-parse --short HEAD', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'dev';
  }
}

export const BUILD_SHA = getSha();
export const BUILD_TIME = new Date().toISOString();

/** 自增版本号：<sha>+<YYYYMMDDHHmmss> */
export const BUILD_VERSION = `${BUILD_SHA}+${BUILD_TIME.slice(0, 19).replace(/[-:T]/g, '')}`;
