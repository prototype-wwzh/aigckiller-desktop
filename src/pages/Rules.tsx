import { useEffect, useMemo, useState } from 'react';
import type { RuleDocInfo } from '../../shared/types';
import { api } from '../lib/api';
import { navigate } from '../lib/router';
import { Icon } from '../components/Icons';
import { MarkdownView } from '../components/MarkdownView';
import { useToast } from '../components/ui';

export function RulesPage({ docId }: { docId?: string }) {
  const toast = useToast();
  const [docs, setDocs] = useState<RuleDocInfo[]>([]);
  const [active, setActive] = useState<string>(docId || 'skill');
  const [content, setContent] = useState<{ info: RuleDocInfo; markdown: string } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void api.rules
      .list()
      .then((list) => {
        setDocs(list);
        if (!docId && list.length) setActive(list[0].id);
      })
      .catch((e) => toast((e as Error).message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (docId && docId !== active) setActive(docId);
  }, [docId, active]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    setLoading(true);
    api.rules
      .read(active)
      .then((r) => {
        if (alive) setContent(r);
      })
      .catch((e) => {
        if (alive) toast((e as Error).message, 'error');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const groups = useMemo(() => {
    const map = new Map<string, RuleDocInfo[]>();
    for (const d of docs) {
      const arr = map.get(d.group) ?? [];
      arr.push(d);
      map.set(d.group, arr);
    }
    return Array.from(map.entries());
  }, [docs]);

  return (
    <div className="page page-enter">
      <div className="page-head">
        <div>
          <h1>规则库</h1>
          <div className="sub">这些是 AI 改写时要遵守的「评分标准」原文，想弄明白为什么这么改可以翻翻；看不懂也没关系，不看不影响正常使用。</div>
        </div>
      </div>
      <div className="rules-grid">
        <nav className="card rules-nav" aria-label="规则文档">
          {groups.map(([group, list]) => (
            <div key={group} className="rules-group">
              <div className="rules-group-title">{group}</div>
              {list.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={`rules-item ${active === d.id ? 'on' : ''}`}
                  onClick={() => {
                    setActive(d.id);
                    navigate(`/rules/${d.id}`);
                  }}
                >
                  <span className="rules-item-title">{d.title}</span>
                  <span className="rules-item-desc">{d.desc}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <section className="card rules-view">
          {content && content.info.id === active ? (
            <>
              <div className="rules-view-head">
                <div>
                  <div className="rules-view-title">{content.info.title}</div>
                  <div className="rules-view-desc">{content.info.desc}</div>
                </div>
                <span className="badge">{content.info.group}</span>
              </div>
              <div className="rules-scroll">
                <MarkdownView markdown={content.markdown} />
              </div>
            </>
          ) : (
            <div className="rules-loading">
              <Icon name="book" size={20} />
              {loading ? '正在读取文档…' : '请选择左侧文档'}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
