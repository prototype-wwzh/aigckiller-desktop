import { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: false });

/** 渲染上游规则库的 Markdown；外链交给系统浏览器打开，站内相对链接不触发页面跳转 */
export function MarkdownView({ markdown }: { markdown: string }) {
  const html = useMemo(() => {
    // 去掉 Markdown 文件头部的 YAML frontmatter（--- ... ---），它属于技能元数据，不是正文
    const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
    const raw = marked.parse(body, { async: false }) as string;
    // 宽表格放进可横向滚动的容器，避免撑破卡片
    return DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } })
      .replace(/<table>/g, '<div class="table-wrap"><table>')
      .replace(/<\/table>/g, '</table></div>');
  }, [markdown]);

  return (
    <div
      className="md"
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest('a');
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute('href') || '';
        if (/^https?:\/\//i.test(href)) window.open(href, '_blank');
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
