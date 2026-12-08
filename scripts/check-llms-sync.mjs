#!/usr/bin/env node
/**
 * 校验 public/llms.txt 与 src/content/blog 的一致性
 *
 * 检查项：
 * 1. 每篇中文文章都在 llms.txt 中有条目
 * 2. llms.txt 中没有指向已删除文章的条目
 * 3. 中英文章一一配对（zh slug ⇄ en/ 同名 slug）
 * 4. 各分节条目数与 AGENTS.md 声明一致
 *
 * 用法：node scripts/check-llms-sync.mjs
 * 退出码：0 = 全部通过，1 = 存在 HIGH 级问题
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());
const BLOG_DIR = path.join(ROOT, 'src/content/blog');
const EN_DIR = path.join(BLOG_DIR, 'en');
const LLMS = path.join(ROOT, 'public/llms.txt');
const AGENTS = path.join(ROOT, 'AGENTS.md');

const issues = [];
const info = [];

function readPostSlugs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mdx'))
    .map((f) => f.replace(/\.mdx$/, ''));
}

const zhSlugs = readPostSlugs(BLOG_DIR);
const enSlugs = readPostSlugs(EN_DIR);

if (!fs.existsSync(LLMS)) {
  console.error('❌ public/llms.txt 不存在');
  process.exit(1);
}

const llmsText = fs.readFileSync(LLMS, 'utf8');
const listed = [
  ...new Set(
    [...llmsText.matchAll(/\(https:\/\/lovanya\.github\.io\/blog\/([^)]+)\)/g)].map(
      (m) => m[1]
    )
  ),
];

// 1) 每篇中文文章都要被列出
for (const slug of zhSlugs) {
  if (!listed.includes(slug)) {
    issues.push({
      severity: 'high',
      type: 'missing-in-llms',
      message: `文章未在 llms.txt 中列出：${slug}`,
    });
  }
}

// 2) llms.txt 不能有幽灵条目
for (const slug of listed) {
  if (!zhSlugs.includes(slug)) {
    issues.push({
      severity: 'high',
      type: 'ghost-in-llms',
      message: `llms.txt 中的条目没有对应文章：${slug}`,
    });
  }
}

// 3) 中英配对
const enSet = new Set(enSlugs);
for (const slug of zhSlugs) {
  if (!enSet.has(slug)) {
    issues.push({
      severity: 'high',
      type: 'missing-en',
      message: `中文文章缺少英文版：${slug}`,
    });
  }
}
const zhSet = new Set(zhSlugs);
for (const slug of enSlugs) {
  if (!zhSet.has(slug)) {
    issues.push({
      severity: 'high',
      type: 'missing-zh',
      message: `英文文章缺少中文版：${slug}`,
    });
  }
}

// 4) AGENTS.md 里声明的数量与实际一致
const agentsText = fs.readFileSync(AGENTS, 'utf8');
const sectionCounts = {};
for (const sec of llmsText.split(/^## /m).slice(1)) {
  const name = sec.split('\n')[0].trim();
  const n = (sec.match(/^- \[/gm) || []).length;
  if (n) sectionCounts[name] = n;
}

const declared = [
  { label: 'LLM 工程专题（核心系列）', re: /`## LLM 工程专题（核心系列）`[^\n]*?(\d+)\s*篇/ },
  { label: '前端架构修仙路（核心系列）', re: /`## 前端架构修仙路（核心系列）`[^\n]*?(\d+)\s*篇/ },
];

for (const d of declared) {
  const m = agentsText.match(d.re);
  if (!m) {
    info.push(`AGENTS.md 中未找到「${d.label}」的数量声明`);
    continue;
  }
  const actual = sectionCounts[d.label];
  if (actual === undefined) {
    issues.push({
      severity: 'medium',
      type: 'section-missing',
      message: `llms.txt 缺少分节：${d.label}`,
    });
    continue;
  }
  if (Number(m[1]) !== actual) {
    issues.push({
      severity: 'high',
      type: 'count-mismatch',
      message: `「${d.label}」数量不一致：AGENTS.md 写 ${m[1]} 篇，llms.txt 实际 ${actual} 篇`,
    });
  }
}

// ─── 输出 ───
console.log('── llms.txt 同步检查 ──');
console.log(`中文文章: ${zhSlugs.length} | 英文文章: ${enSlugs.length} | llms.txt 条目: ${listed.length}`);
console.log('分节条目数:');
for (const [k, v] of Object.entries(sectionCounts)) {
  console.log(`  ${k.padEnd(28)} ${v}`);
}

if (info.length) {
  console.log('\nℹ️ 提示:');
  info.forEach((i) => console.log(`  - ${i}`));
}

const highs = issues.filter((i) => i.severity === 'high');
const meds = issues.filter((i) => i.severity === 'medium');

if (issues.length === 0) {
  console.log('\n✅ 关键检查全部通过');
  process.exit(0);
}

if (meds.length) {
  console.log('\n⚠️ MEDIUM:');
  meds.forEach((i) => console.log(`  - ${i.message}`));
}
if (highs.length) {
  console.log('\n❌ HIGH:');
  highs.forEach((i) => console.log(`  - ${i.message}`));
}
process.exit(1);
