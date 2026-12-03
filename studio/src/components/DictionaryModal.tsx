'use client';

import { useState, useEffect, useRef } from 'react';
import type { CustomTerm, CustomTermCategory, GrammarRule } from '@/types';
import { CUSTOM_CATEGORIES } from '@/types';
import {
  getAllCustomTerms, addCustomTerm, deleteCustomTerm, bulkAddCustomTerms,
  getAllGrammarRules, addGrammarRule, toggleGrammarRule, deleteGrammarRule,
} from '@/lib/db';

type Tab = '내 단어장' | '문법 규칙' | '기독교 표준 사전';

interface DictionaryModalProps {
  onClose: () => void;
}

export default function DictionaryModal({ onClose }: DictionaryModalProps) {
  const [activeTab, setActiveTab] = useState<Tab>('내 단어장');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl mx-4 flex flex-col overflow-hidden"
        style={{ maxHeight: '85vh' }}>
        {/* Modal header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="font-bold text-base" style={{ color: 'var(--color-primary-dark)' }}>
            단어장 및 규칙 관리
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl transition-colors leading-none"
          >
            ✕
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-100 px-6 gap-1">
          {(['내 단어장', '문법 규칙', '기독교 표준 사전'] as Tab[]).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`py-3 px-4 text-sm font-medium border-b-2 transition-colors ${
                activeTab === tab
                  ? 'border-current'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
              style={activeTab === tab ? { color: 'var(--color-primary)', borderColor: 'var(--color-primary)' } : {}}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === '내 단어장' && <MyWordbook />}
          {activeTab === '문법 규칙' && <GrammarRules />}
          {activeTab === '기독교 표준 사전' && <StandardDictionary />}
        </div>
      </div>
    </div>
  );
}

// ─── Tab 1: My Wordbook ───────────────────────────────────────────────────────

function MyWordbook() {
  const [terms, setTerms] = useState<CustomTerm[]>([]);
  const [newWord, setNewWord] = useState('');
  const [newCategory, setNewCategory] = useState<CustomTermCategory>('신학용어');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getAllCustomTerms().then(t => { setTerms(t); setLoading(false); });
  }, []);

  const handleAdd = async () => {
    const word = newWord.trim();
    if (!word) return;
    if (terms.some(t => t.word === word)) {
      alert('이미 등록된 단어입니다.');
      return;
    }
    const id = await addCustomTerm({ word, category: newCategory });
    setTerms(prev => [{ id, word, category: newCategory }, ...prev]);
    setNewWord('');
  };

  const handleDelete = async (id: number) => {
    await deleteCustomTerm(id);
    setTerms(prev => prev.filter(t => t.id !== id));
  };

  const handleExcelUpload = async (file: File) => {
    const XLSX = await import('xlsx');
    const data = await file.arrayBuffer();
    const wb = XLSX.read(data);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<{ 단어: string; 분류: string }>(ws);
    const toAdd = rows
      .filter(r => r.단어 && !terms.some(t => t.word === r.단어))
      .map(r => ({
        word: String(r.단어),
        category: (CUSTOM_CATEGORIES.includes(r.분류 as CustomTermCategory) ? r.분류 : '기타') as CustomTermCategory,
      }));
    if (toAdd.length === 0) { alert('추가할 새 단어가 없습니다.'); return; }
    await bulkAddCustomTerms(toAdd);
    const refreshed = await getAllCustomTerms();
    setTerms(refreshed);
    alert(`${toAdd.length}개 단어가 추가되었습니다.`);
  };

  const handleExcelExport = async () => {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(
      terms.map(t => ({ 분류: t.category, 단어: t.word }))
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '내 단어장');
    XLSX.writeFile(wb, '내_단어장.xlsx');
  };

  const filtered = terms.filter(t =>
    t.word.includes(search) || t.category.includes(search)
  );

  return (
    <div className="p-6">
      {/* Add word row */}
      <div className="flex gap-2 mb-5">
        <input
          type="text"
          value={newWord}
          onChange={e => setNewWord(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleAdd()}
          placeholder="표준 표기 단어 입력"
          className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2"
          style={{ '--tw-ring-color': 'var(--color-primary)' } as React.CSSProperties}
        />
        <select
          value={newCategory}
          onChange={e => setNewCategory(e.target.value as CustomTermCategory)}
          className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none cursor-pointer"
        >
          {CUSTOM_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <button
          onClick={handleAdd}
          className="px-4 py-2 text-sm font-medium text-white rounded-lg hover:brightness-95 transition-all"
          style={{ background: 'var(--color-primary)' }}
        >
          단어 등록
        </button>
      </div>

      {/* Search + actions */}
      <div className="flex items-center gap-2 mb-4">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="검색..."
          className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none"
        />
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) handleExcelUpload(f); e.target.value = ''; }}
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-600"
        >
          엑셀 업로드
        </button>
        <button
          onClick={handleExcelExport}
          className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-600"
        >
          내보내기
        </button>
      </div>

      {/* Term count */}
      <p className="text-xs text-gray-400 mb-3">총 {terms.length}개 단어 · AI가 오기/변형 표기를 자동 감지합니다</p>

      {/* Table */}
      {loading ? (
        <div className="text-center py-8 text-sm text-gray-400">불러오는 중...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-8 text-sm text-gray-400">
          {search ? '검색 결과가 없습니다' : '등록된 단어가 없습니다. 위에서 추가해주세요.'}
        </div>
      ) : (
        <div className="rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-500">분류</th>
                <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-500">표준 단어</th>
                <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-500">AI 감지 예시</th>
                <th className="px-4 py-2.5 text-xs font-medium text-gray-500 text-right">삭제</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map(term => (
                <tr key={term.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-2.5">
                    <span
                      className="inline-block text-xs px-2 py-0.5 rounded-full border font-medium"
                      style={{
                        background: 'var(--color-accent-light)',
                        color: 'var(--color-primary-dark)',
                        borderColor: 'var(--color-accent-border)',
                      }}
                    >
                      {term.category}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--color-primary-dark)' }}>
                    {term.word}
                  </td>
                  <td className="px-4 py-2.5 text-gray-400 text-xs">
                    AI 자동 감지
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      onClick={() => term.id && handleDelete(term.id)}
                      className="text-gray-300 hover:text-red-400 transition-colors text-base leading-none"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Tab 2: Grammar Rules ─────────────────────────────────────────────────────

function GrammarRules() {
  const [rules, setRules] = useState<GrammarRule[]>([]);
  const [newRule, setNewRule] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getAllGrammarRules().then(r => { setRules(r); setLoading(false); });
  }, []);

  const handleAdd = async () => {
    const text = newRule.trim();
    if (!text) return;
    const id = await addGrammarRule(text);
    setRules(prev => [...prev, { id, text, enabled: true }]);
    setNewRule('');
  };

  const handleToggle = async (id: number, enabled: boolean) => {
    await toggleGrammarRule(id, enabled);
    setRules(prev => prev.map(r => r.id === id ? { ...r, enabled } : r));
  };

  const handleDelete = async (id: number) => {
    await deleteGrammarRule(id);
    setRules(prev => prev.filter(r => r.id !== id));
  };

  return (
    <div className="p-6">
      <p className="text-sm text-gray-500 mb-4">
        자연어로 교정 규칙을 입력하세요. AI가 원고에서 해당 규칙을 적용합니다.
      </p>

      {/* Add rule */}
      <div className="flex gap-2 mb-6">
        <input
          type="text"
          value={newRule}
          onChange={e => setNewRule(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleAdd()}
          placeholder="예: '예배를 보다'를 '예배드리다'로 교정할 것"
          className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2"
          style={{ '--tw-ring-color': 'var(--color-primary)' } as React.CSSProperties}
        />
        <button
          onClick={handleAdd}
          className="px-4 py-2 text-sm font-medium text-white rounded-lg hover:brightness-95"
          style={{ background: 'var(--color-primary)' }}
        >
          추가
        </button>
      </div>

      {/* Rules list */}
      {loading ? (
        <div className="text-center py-8 text-sm text-gray-400">불러오는 중...</div>
      ) : rules.length === 0 ? (
        <div className="text-center py-8 text-sm text-gray-400">
          아직 등록된 규칙이 없습니다.
        </div>
      ) : (
        <div className="space-y-2">
          {rules.map(rule => (
            <div
              key={rule.id}
              className="flex items-center gap-3 px-4 py-3 rounded-xl border border-gray-200 hover:border-gray-300 transition-colors"
            >
              {/* Toggle */}
              <button
                onClick={() => rule.id && handleToggle(rule.id, !rule.enabled)}
                className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors ${
                  rule.enabled ? '' : 'bg-gray-200'
                }`}
                style={rule.enabled ? { background: 'var(--color-primary)' } : {}}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    rule.enabled ? 'translate-x-4' : 'translate-x-1'
                  }`}
                />
              </button>

              {/* Rule text */}
              <span className={`flex-1 text-sm ${rule.enabled ? 'text-gray-800' : 'text-gray-400 line-through'}`}>
                {rule.text}
              </span>

              {/* Delete */}
              <button
                onClick={() => rule.id && handleDelete(rule.id)}
                className="text-gray-300 hover:text-red-400 transition-colors"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Tab 3: Standard Dictionary ───────────────────────────────────────────────

function StandardDictionary() {
  const handleDownload = () => {
    // Link to the public file
    const a = document.createElement('a');
    a.href = '/default_terms.json';
    a.download = '기독교_표준_용어사전.json';
    a.click();
  };

  return (
    <div className="p-6">
      <div
        className="rounded-2xl p-6 border"
        style={{ background: 'var(--color-accent-light)', borderColor: 'var(--color-accent-border)' }}
      >
        <div className="flex items-start gap-4">
          <div className="text-3xl">📖</div>
          <div className="flex-1">
            <h3 className="font-bold mb-1" style={{ color: 'var(--color-primary-dark)' }}>
              기독교 표준 용어사전
            </h3>
            <p className="text-sm text-gray-600 mb-3">
              총 <span className="font-semibold" style={{ color: 'var(--color-primary)' }}>2,872단어</span> 기본 내장
            </p>
            <div className="text-xs text-gray-500 space-y-1 mb-4">
              <div className="flex gap-2 flex-wrap">
                <span className="bg-white/60 px-2 py-0.5 rounded">성경인명/민족 1,166</span>
                <span className="bg-white/60 px-2 py-0.5 rounded">성경지명 704</span>
                <span className="bg-white/60 px-2 py-0.5 rounded">기독교일반 590</span>
                <span className="bg-white/60 px-2 py-0.5 rounded">신학/교리 309</span>
                <span className="bg-white/60 px-2 py-0.5 rounded">성경 66권 66</span>
                <span className="bg-white/60 px-2 py-0.5 rounded">기타 37</span>
              </div>
            </div>
            <button
              onClick={handleDownload}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-xl hover:brightness-95 transition-all"
              style={{ background: 'var(--color-primary)' }}
            >
              ⬇ 사전 데이터 다운로드 (.json)
            </button>
          </div>
        </div>
      </div>

      <div className="mt-4 p-4 bg-gray-50 rounded-xl text-xs text-gray-500 leading-relaxed">
        <p>이 사전은 교정 시 자동으로 적용됩니다. 별도의 활성화가 필요하지 않습니다.</p>
        <p className="mt-1">오기 표기가 감지되면 오른쪽 교정 제안 패널에 표시됩니다.</p>
      </div>
    </div>
  );
}
