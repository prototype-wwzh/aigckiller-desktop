import { useEffect, useState } from 'react';
import type { LegalDocKey, LegalDocs } from '../../shared/types';
import { api } from '../lib/api';
import { Button, Modal, Segmented, useToast } from './ui';

const TABS: { value: LegalDocKey; label: string }[] = [
  { value: 'summary', label: '中文要点与免责' },
  { value: 'license', label: '许可证全文' },
  { value: 'copyright', label: '版权与官方声明' },
  { value: 'thirdParty', label: '第三方许可' },
  { value: 'readme', label: '用户必读' },
  { value: 'verify', label: '签名核验' },
];

export function LegalModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [tab, setTab] = useState<LegalDocKey>('summary');
  const [docs, setDocs] = useState<LegalDocs | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open || docs) return;
    let alive = true;
    api.app
      .legal()
      .then((d) => {
        if (alive) setDocs(d);
      })
      .catch((e) => {
        if (alive) setErr(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [open, docs]);

  return (
    <Modal open={open} onClose={onClose} width={860}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h3>许可、版权与免责声明</h3>
        <Button variant="ghost" size="sm" onClick={onClose}>
          关闭
        </Button>
      </div>
      <p style={{ fontSize: 12.5 }}>
        著作权人：prototype-wwzh ｜ 个人与团体内部使用免费，禁止销售、变相收费、修改与二次封装，允许附许可原样免费转发。本软件非 OSI 开源软件。
      </p>
      <div className="legal-tabs">
        <Segmented<LegalDocKey> value={tab} options={TABS} onChange={setTab} />
      </div>
      {err ? <pre className="legal-pre">{err}</pre> : null}
      {!err && !docs ? <p style={{ fontSize: 13, margin: '14px 0' }}>正在读取随软件附带的许可文件…</p> : null}
      {docs ? <pre className="legal-pre">{docs[tab]}</pre> : null}
      <div className="modal-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            size="sm"
            icon="external"
            onClick={() => {
              void api.app.openOfficial('repo').catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'));
            }}
          >
            官方仓库
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon="download"
            onClick={() => {
              void api.app.openOfficial('releases').catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'));
            }}
          >
            官方下载页
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon="folder"
          onClick={() => {
            void api.app.openLegalFolder().catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'));
          }}
        >
          打开本地许可文件夹
        </Button>
      </div>
    </Modal>
  );
}
