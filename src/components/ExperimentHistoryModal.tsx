import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Trash2,
  X,
} from 'lucide-react';
import {
  exportRecordsToJsonl,
  type ExperimentRecord,
} from '../services/experimentService';
import type { StyleIntensity } from '../types/stylometry';

interface ExperimentHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  records: ExperimentRecord[];
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
}

const INTENSITY_LABEL: Record<StyleIntensity, string> = {
  light: '轻度润色',
  standard: '标准迁移',
  deep: '深度仿写',
};

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const ExperimentHistoryModal: React.FC<ExperimentHistoryModalProps> = ({
  isOpen,
  onClose,
  records,
  onDeleteRecord,
  onClearAll,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setConfirmClear(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 backdrop-blur-[2px] p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exp-history-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[86vh] bg-[#FAF8F5] border border-[#E7E5E4] rounded-lg shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-white px-6 py-4 border-b border-[#E7E5E4] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="exp-history-title"
              className="text-base font-serif font-semibold text-[#1C1917] flex items-center gap-2"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#B42318]" />
              仿写实验批次记录（Colab JSONL 导出）
            </h2>
            <p className="text-xs text-[#78716C] mt-0.5 tabular-figure">
              已留痕 {records.length} 条实验样本 · 每行包含源文本、编译 Prompt、多轮成稿与本地质检数据，可直接用{' '}
              <span className="font-mono">pandas.read_json(..., lines=True)</span> 读取
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#78716C] hover:text-[#1C1917] cursor-pointer"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="bg-white px-6 py-3 border-b border-[#F0EEEB] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => exportRecordsToJsonl(records, 'mowen_eval_batch')}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] disabled:bg-[#D6D3D1] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            批量导出全部 {records.length} 条记录 (.jsonl)
          </button>

          {records.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              {confirmClear ? (
                <>
                  <span className="text-[#78716C]">确认清空所有本地实验记录？</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="text-[#B42318] font-medium hover:underline cursor-pointer"
                  >
                    确认清空
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-[#78716C] hover:text-[#1C1917] cursor-pointer"
                  >
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="text-[#78716C] hover:text-[#B42318] transition-colors cursor-pointer"
                >
                  清空全部记录
                </button>
              )}
            </div>
          )}
        </div>

        {/* Records List */}
        <div className="flex-1 overflow-y-auto p-6">
          {records.length === 0 ? (
            <div className="bg-white border border-[#E7E5E4] rounded-lg p-10 text-center text-xs text-[#78716C]">
              尚无已保存的仿写实验记录。在工作台运行一次受控仿写后，结果将自动归档至此，随时可批量导出为标准 JSONL 供 Colab 评测。
            </div>
          ) : (
            <div className="space-y-3">
              {records.map((rec) => {
                const lastRound = rec.rounds[rec.rounds.length - 1];
                return (
                  <article
                    key={rec.id}
                    className="bg-white border border-[#E7E5E4] rounded-lg p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-serif font-semibold text-[#1C1917]">
                          {rec.profileName}
                        </span>
                        <span aria-hidden="true" className="text-[#D6D3D1]">
                          ·
                        </span>
                        <span className="text-[#57534E]">{INTENSITY_LABEL[rec.intensity]}</span>
                        <span aria-hidden="true" className="text-[#D6D3D1]">
                          ·
                        </span>
                        <span className="font-mono text-[11px] text-[#78716C]">{rec.modelId}</span>
                        <span aria-hidden="true" className="text-[#D6D3D1]">
                          ·
                        </span>
                        <span className="text-[#78716C] tabular-figure">
                          {rec.rounds.length} 轮结果 · {formatTime(rec.timestamp)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {lastRound?.passed && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            质检通过
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => exportRecordsToJsonl([rec], `mowen_${rec.profileName}`)}
                          className="inline-flex items-center gap-1 text-xs text-[#1E3A5F] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          导出单条
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(rec.id)}
                          className="p-1 text-[#A8A29E] hover:text-[#B42318] transition-colors cursor-pointer"
                          aria-label="删除此条实验记录"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-[#57534E] line-clamp-2 literary-prose">
                      源文：{rec.sourceText}
                    </p>

                    {lastRound && (
                      <div className="pt-1.5 border-t border-[#F0EEEB] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#78716C] tabular-figure font-mono">
                        <span>源文 {rec.sourceChars} 字</span>
                        <span>末轮成稿 {lastRound.outputChars} 字</span>
                        {lastRound.beforeDelta !== null && lastRound.afterDelta !== null && (
                          <span>
                            Delta {lastRound.beforeDelta.toFixed(2)} →{' '}
                            {lastRound.afterDelta.toFixed(2)}
                          </span>
                        )}
                        {lastRound.semanticFidelityScore !== null && (
                          <span>保真 {lastRound.semanticFidelityScore}</span>
                        )}
                        {lastRound.fluencyScore !== null && (
                          <span>流畅 {lastRound.fluencyScore}</span>
                        )}
                        <span className="font-sans">基准：{rec.baselineName}</span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
