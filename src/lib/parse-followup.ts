/**
 * 追问问题解析器
 * 把 AI 输出里"延伸追问"段的每个问题提取出来，并注入可点击按钮
 *
 * 支持格式（按 GLM-4-Flash 实际输出归纳）：
 * - **问题 1**: text / 问题 1: text
 * - **追问 1**: text / 追问 1: text
 * - **面试官可能会问**: text / 面试官可能会问：text
 * - 列表项：1. text / - text / * text
 * - 裸问题行：text？/ text?
 * - 问题 + 提示同一行：text？思路提示：答案
 * - 问题 + 提示分两行：text？\n思路提示：答案
 * - 整行加粗：**text？**
 */

export interface FollowupQuestion {
  question: string;
  hint?: string;
}

/** 行首「思路提示 / 提示 / 参考 / 补充 / 备注 / 说明」标签 */
const HINT_LABEL =
  /^(?:思路提示|思路|提示|参考|补充|备注|说明)\s*[:：]\s*/;

/** 行首「问题 / 追问 / 面试官可能会问 / 题」标签（允许 **问题 1**: 或 **问题 1** 两种闭合方式） */
const QUESTION_LABEL =
  /^(\*\*)?\s*(?:问题|追问|面试官(?:可能会问)?|题)\s*\d*\s*(\*\*)?\s*[:：]\s*/;

/** 列表项前缀（- / * / 1.） */
const LIST_PREFIX = /^(\s*(?:[-*]\s+|\d+\.\s+))/;

interface ParsedLine {
  question: string;
  hint?: string;
  indent: string;
}

/**
 * 解析单行 → 问题 + 可选提示
 * 返回 null 表示该行不是问题（提示行、空行、代码行等）
 */
function parseQuestionLine(rawLine: string): ParsedLine | null {
  const prefixMatch = rawLine.match(LIST_PREFIX);
  const indent = prefixMatch ? prefixMatch[1] : '';
  let body = rawLine.slice(indent.length).trim();

  if (!body) return null;
  // 已经是注入过的按钮
  if (body.includes('<button')) return null;

  // 剥掉行首标签：**问题 1**: / 追问 2: / 面试官可能会问：
  body = body.replace(QUESTION_LABEL, '');
  // 剥掉加粗标记（整行加粗 **text？** → text？）
  body = body.replace(/\*\*/g, '').trim();
  if (!body) return null;

  // 纯提示行 → 不是问题
  if (HINT_LABEL.test(body)) return null;

  // 找问号：问号之前是问题本体
  const zhIdx = body.indexOf('？');
  const enIdx = body.indexOf('?');
  const qIdx = zhIdx >= 0 ? zhIdx : enIdx;
  if (qIdx < 0) return null;

  const question = body.slice(0, qIdx + 1).trim();
  if (question.length < 4 || question.length > 200) return null;

  // 问号之后：可能是「思路提示：xxx」，也可能直接是提示文本
  const rest = body.slice(qIdx + 1).trim();
  let hint: string | undefined;
  const hintMatch = rest.match(HINT_LABEL);
  if (hintMatch) {
    hint = rest.slice(hintMatch[0].length).trim();
  } else if (rest) {
    hint = rest.replace(/^[。.，,、；;]\s*/, '').trim() || undefined;
  }

  return { question, hint, indent };
}

/**
 * 从 AI 回答文本中提取追问段里的问题
 */
export function extractFollowups(text: string): FollowupQuestion[] {
  // 定位"延伸追问"或"进一步追问"段，匹配到下一个 ## 标题或文末
  const headerRe = /(?:延伸|进一步)?追问\s*[:：]?\s*\n([\s\S]*?)(?=\n##\s|$)/;
  const m = text.match(headerRe);
  if (!m || !m[1]) {
    return extractFromText(text);
  }
  return extractFromText(m[1]);
}

/**
 * 从给定文本里提取所有问题（行级匹配）
 */
function extractFromText(text: string): FollowupQuestion[] {
  const out: FollowupQuestion[] = [];
  let pendingHint: string | undefined;

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;

    const parsed = parseQuestionLine(raw);
    if (parsed) {
      out.push({ question: parsed.question, hint: parsed.hint });
      pendingHint = undefined;
      continue;
    }

    // 单独的提示行 → 挂到上一个问题上
    const hintOnly = line.replace(/\*\*/g, '').trim().match(HINT_LABEL);
    if (hintOnly && out.length > 0 && !out[out.length - 1].hint) {
      out[out.length - 1].hint = line
        .replace(/\*\*/g, '')
        .trim()
        .slice(hintOnly[0].length)
        .trim();
      pendingHint = undefined;
      continue;
    }
    pendingHint = undefined;
  }

  void pendingHint;
  return out;
}

/**
 * 把追问问题注入 markdown 文本，转成可点击按钮 HTML
 * - 限定在"延伸追问"段内（避免误匹配主体正文里的问句）
 * - 在源 markdown 里插入 <button class="ai-followup-btn" data-fuq-q="...">...</button>
 * - marked 会原样保留 inline HTML 标签
 */
export function injectFollowupButtons(text: string): string {
  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const transformSection = (section: string): string => {
    const lines = section.split('\n');
    const out: string[] = [];
    // 记录最近一行是否为「已注入按钮」，以便把下一行的提示挂上去
    let lastWasButton = false;

    for (const raw of lines) {
      const trimmed = raw.trim();

      // 空行
      if (!trimmed) {
        out.push(raw);
        lastWasButton = false;
        continue;
      }

      // 纯提示行 → 挂到上一个按钮后面
      const hintOnly = trimmed.replace(/\*\*/g, '').trim().match(HINT_LABEL);
      if (hintOnly) {
        const hintText = trimmed
          .replace(/\*\*/g, '')
          .trim()
          .slice(hintOnly[0].length)
          .trim();
        if (lastWasButton && hintText) {
          const idx = out.length - 1;
          out[idx] =
            out[idx] +
            ` <span class="ai-followup-hint">${escape(hintText)}</span>`;
        }
        out.push('');
        continue;
      }

      const parsed = parseQuestionLine(raw);
      if (!parsed) {
        out.push(raw);
        lastWasButton = false;
        continue;
      }

      const safe = escape(parsed.question);
      const hintHtml = parsed.hint
        ? ` <span class="ai-followup-hint">${escape(parsed.hint)}</span>`
        : '';
      out.push(
        `${parsed.indent}<button type="button" class="ai-followup-btn" data-fuq-q="${safe}"><strong>${safe}</strong></button>${hintHtml}`
      );
      lastWasButton = true;
    }

    return out.join('\n');
  };

  // 定位"延伸追问"或"进一步追问"段
  const headerRe = /((?:延伸|进一步)?追问\s*[:：]?\s*\n)([\s\S]*?)(?=\n##\s|$)/;
  const m = text.match(headerRe);
  if (!m) {
    // 没有追问段，不动原文本
    return text;
  }

  const before = text.substring(0, m.index);
  const header = m[1];
  const section = m[2];
  const after = text.substring(m.index + m[0].length);

  return before + header + transformSection(section) + after;
}
