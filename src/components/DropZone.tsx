import { useRef, useState, type DragEvent } from 'react';
import { api } from '../lib/api';
import { fileKind, formatBytes } from '../lib/format';
import { Icon, type IconName } from './Icons';
import { useToast } from './ui';

const ICON_BY_KIND: Record<string, IconName> = {
  docx: 'fileText',
  zip: 'fileZip',
  pdf: 'filePdf',
  html: 'fileHtml',
  other: 'fileText',
};

const ALLOWED: Record<string, string[]> = {
  paper: ['docx'],
  report: ['zip', 'html', 'pdf'],
  returned: ['zip', 'html', 'pdf'],
  any: ['docx', 'zip', 'html', 'pdf'],
};

/** 拖拽 / 点击选择文件。value 存在时显示已选文件卡片。 */
export function DropZone({
  kind,
  value,
  onChange,
  onPicked,
  title,
  hint,
  icon,
  compact,
  disabled,
}: {
  kind: 'paper' | 'report' | 'returned' | 'any';
  value?: string | null;
  onChange?: (path: string | null) => void;
  onPicked?: (path: string) => void;
  title: string;
  hint: string;
  icon?: IconName;
  compact?: boolean;
  disabled?: boolean;
}) {
  const toast = useToast();
  const [over, setOver] = useState(false);
  const dragDepth = useRef(0);

  const accept = (p: string) => {
    const k = fileKind(p);
    if (!ALLOWED[kind].includes(k)) {
      const need = kind === 'paper' ? '.docx 论文原稿' : '.zip / .html / .pdf 检测报告';
      toast(`文件格式不支持，这里需要 ${need}`, 'error');
      return;
    }
    if (onPicked) onPicked(p);
    if (onChange) onChange(p);
  };

  const browse = async () => {
    if (disabled) return;
    try {
      const p = await api.dialog.pick(kind === 'any' ? 'report' : kind);
      if (p) accept(p);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setOver(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const p = api.pathForFile(file);
    if (!p) {
      toast('无法读取拖入的文件路径，请点击选择文件', 'error');
      return;
    }
    accept(p);
  };

  if (value) {
    const k = fileKind(value);
    const name = value.replace(/\\/g, '/').split('/').pop() || value;
    return (
      <div className="file-card">
        <div className={`file-icon ${k === 'other' ? 'out' : k}`}>
          <Icon name={ICON_BY_KIND[k] ?? 'fileText'} size={19} />
        </div>
        <div className="file-meta">
          <div className="file-name" title={value}>
            {name}
          </div>
          <div className="file-sub" title={value}>
            {value.replace(/\\/g, '/').split('/').slice(0, -1).join('/')}
          </div>
        </div>
        {onChange ? (
          <>
            <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={browse}>
              更换
            </button>
            <button type="button" className="btn btn-icon btn-sm" title="移除" aria-label="移除文件" disabled={disabled} onClick={() => onChange(null)}>
              <Icon name="x" size={15} />
            </button>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`dropzone ${over ? 'over' : ''} ${compact ? 'compact' : ''}`}
      disabled={disabled}
      onClick={browse}
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepth.current += 1;
        if (!disabled) setOver(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setOver(false);
      }}
      onDrop={onDrop}
    >
      <span className="dropzone-icon">
        <Icon name={icon ?? 'upload'} size={19} />
      </span>
      <span className="dropzone-title">{title}</span>
      <span className="dropzone-hint">{hint}</span>
    </button>
  );
}

/** 输出文件行 */
export function FileRow({ path, name, sub, kind, onOpen, onShow }: { path: string; name: string; sub?: string; kind: 'single' | 'clone10' | 'harvest' | 'summary'; onOpen: () => void; onShow: () => void }) {
  const icon: IconName = kind === 'summary' ? 'fileText' : 'fileText';
  const tone = kind === 'summary' ? 'docx' : 'out';
  return (
    <div className="file-row">
      <div className={`file-icon ${tone}`}>
        <Icon name={icon} size={18} />
      </div>
      <div className="file-meta">
        <div className="file-name" title={path}>
          {name}
        </div>
        {sub ? <div className="file-sub">{sub}</div> : null}
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onShow} title="在文件夹中显示">
        定位
      </button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={onOpen} title="用系统默认程序打开">
        打开
      </button>
    </div>
  );
}

export function bytesText(n: number): string {
  return formatBytes(n);
}
