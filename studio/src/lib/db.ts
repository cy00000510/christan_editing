import Dexie, { type Table } from 'dexie';
import type { CustomTerm, GrammarRule } from '@/types';
import {
  getCurrentUserId,
  pushTermToCloud,
  pushTermsBatchToCloud,
  deleteTermFromCloud,
  pushRuleToCloud,
  updateRuleInCloud,
  deleteRuleFromCloud,
  mergeLocalAndCloudData,
  type CloudSyncSummary,
} from '@/lib/cloudSync';

class StudioDB extends Dexie {
  customTerms!: Table<CustomTerm>;
  grammarRules!: Table<GrammarRule>;

  constructor() {
    super('ChristianStudioDB');
    this.version(1).stores({
      customTerms: '++id, word, category',
      grammarRules: '++id, enabled',
    });
    this.version(2).stores({
      customTerms: '++id, word, category',
      grammarRules: '++id, enabled',
    });
  }
}

export const db = new StudioDB();

// Custom terms helpers
export async function getAllCustomTerms(): Promise<CustomTerm[]> {
  return db.customTerms.orderBy('id').reverse().toArray();
}

export async function addCustomTerm(term: Omit<CustomTerm, 'id'>): Promise<number> {
  const id = await db.customTerms.add({ ...term, createdAt: new Date() });
  const uid = getCurrentUserId();
  if (uid) {
    try {
      const cloudId = await pushTermToCloud(uid, { word: term.word, category: term.category });
      if (cloudId) {
        await db.customTerms.update(id, { cloudId });
      }
    } catch (err) {
      console.error('Failed to sync new term to Firestore:', err);
    }
  }
  return id;
}

export async function deleteCustomTerm(id: number): Promise<void> {
  const existing = await db.customTerms.get(id);
  await db.customTerms.delete(id);

  const uid = getCurrentUserId();
  if (uid && existing?.cloudId) {
    try {
      await deleteTermFromCloud(uid, existing.cloudId);
    } catch (err) {
      console.error('Failed to delete term from Firestore:', err);
    }
  }
}

export async function bulkAddCustomTerms(terms: Omit<CustomTerm, 'id'>[]): Promise<void> {
  const withDates = terms.map((t) => ({ ...t, createdAt: new Date() }));
  const ids = (await db.customTerms.bulkAdd(withDates, { allKeys: true })) as number[];

  const uid = getCurrentUserId();
  if (uid && ids.length > 0) {
    try {
      const cloudIds = await pushTermsBatchToCloud(
        uid,
        terms.map((t) => ({ word: t.word, category: t.category }))
      );
      await Promise.all(
        ids.map((localId, idx) =>
          cloudIds[idx] ? db.customTerms.update(localId, { cloudId: cloudIds[idx] }) : Promise.resolve()
        )
      );
    } catch (err) {
      console.error('Failed to bulk sync terms to Firestore:', err);
    }
  }
}

// Grammar rule helpers
export async function getAllGrammarRules(): Promise<GrammarRule[]> {
  return db.grammarRules.orderBy('id').toArray();
}

export async function addGrammarRule(text: string): Promise<number> {
  const id = await db.grammarRules.add({ text, enabled: true, createdAt: new Date() });
  const uid = getCurrentUserId();
  if (uid) {
    try {
      const cloudId = await pushRuleToCloud(uid, { text, enabled: true });
      if (cloudId) {
        await db.grammarRules.update(id, { cloudId });
      }
    } catch (err) {
      console.error('Failed to sync new rule to Firestore:', err);
    }
  }
  return id;
}

export async function toggleGrammarRule(id: number, enabled: boolean): Promise<void> {
  await db.grammarRules.update(id, { enabled });
  const existing = await db.grammarRules.get(id);
  const uid = getCurrentUserId();
  if (uid && existing?.cloudId) {
    try {
      await updateRuleInCloud(uid, existing.cloudId, enabled);
    } catch (err) {
      console.error('Failed to update rule in Firestore:', err);
    }
  }
}

export async function deleteGrammarRule(id: number): Promise<void> {
  const existing = await db.grammarRules.get(id);
  await db.grammarRules.delete(id);

  const uid = getCurrentUserId();
  if (uid && existing?.cloudId) {
    try {
      await deleteRuleFromCloud(uid, existing.cloudId);
    } catch (err) {
      console.error('Failed to delete rule from Firestore:', err);
    }
  }
}

/** Merge local IndexedDB terms/rules with Firestore when a user signs in. */
export async function syncWithCloud(uid: string): Promise<CloudSyncSummary> {
  return mergeLocalAndCloudData(uid, {
    getAllTerms: getAllCustomTerms,
    saveTermCloudId: async (id, cloudId) => {
      await db.customTerms.update(id, { cloudId });
    },
    insertLocalTerm: async (term) => db.customTerms.add(term),
    getAllRules: getAllGrammarRules,
    saveRuleCloudId: async (id, cloudId) => {
      await db.grammarRules.update(id, { cloudId });
    },
    insertLocalRule: async (rule) => db.grammarRules.add(rule),
  });
}
