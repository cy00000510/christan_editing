import {
  collection,
  doc,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase';
import type { CustomTerm, CustomTermCategory, GrammarRule } from '@/types';

export interface CloudSyncSummary {
  uploaded: number;
  downloaded: number;
  totalTerms: number;
  totalRules: number;
}

export function getCurrentUserId(): string | null {
  return getFirebaseAuth()?.currentUser?.uid ?? null;
}

export async function pushTermToCloud(
  uid: string,
  term: Omit<CustomTerm, 'id' | 'cloudId'>
): Promise<string | null> {
  const db = getFirebaseDb();
  if (!db) return null;

  const colRef = collection(db, 'users', uid, 'customTerms');
  const docRef = await addDoc(colRef, {
    word: term.word,
    category: term.category,
    createdAt: serverTimestamp(),
  });
  return docRef.id;
}

export async function pushTermsBatchToCloud(
  uid: string,
  terms: Omit<CustomTerm, 'id' | 'cloudId'>[]
): Promise<string[]> {
  const db = getFirebaseDb();
  if (!db || terms.length === 0) return [];

  const colRef = collection(db, 'users', uid, 'customTerms');
  const batch = writeBatch(db);
  const ids: string[] = [];

  for (const t of terms) {
    const ref = doc(colRef);
    ids.push(ref.id);
    batch.set(ref, {
      word: t.word,
      category: t.category,
      createdAt: serverTimestamp(),
    });
  }

  await batch.commit();
  return ids;
}

export async function deleteTermFromCloud(uid: string, cloudId: string): Promise<void> {
  const db = getFirebaseDb();
  if (!db || !cloudId) return;
  await deleteDoc(doc(db, 'users', uid, 'customTerms', cloudId));
}

export async function pushRuleToCloud(
  uid: string,
  rule: Pick<GrammarRule, 'text' | 'enabled'>
): Promise<string | null> {
  const db = getFirebaseDb();
  if (!db) return null;

  const colRef = collection(db, 'users', uid, 'grammarRules');
  const docRef = await addDoc(colRef, {
    text: rule.text,
    enabled: rule.enabled,
    createdAt: serverTimestamp(),
  });
  return docRef.id;
}

export async function updateRuleInCloud(
  uid: string,
  cloudId: string,
  enabled: boolean
): Promise<void> {
  const db = getFirebaseDb();
  if (!db || !cloudId) return;
  await updateDoc(doc(db, 'users', uid, 'grammarRules', cloudId), { enabled });
}

export async function deleteRuleFromCloud(uid: string, cloudId: string): Promise<void> {
  const db = getFirebaseDb();
  if (!db || !cloudId) return;
  await deleteDoc(doc(db, 'users', uid, 'grammarRules', cloudId));
}

/**
 * Bidirectional merge between local IndexedDB and Firestore for the signed-in user.
 * Local-only items are uploaded; cloud-only items are saved locally (deduped by word/text).
 */
export async function mergeLocalAndCloudData(
  uid: string,
  localDb: {
    getAllTerms: () => Promise<CustomTerm[]>;
    saveTermCloudId: (id: number, cloudId: string) => Promise<void>;
    insertLocalTerm: (term: Omit<CustomTerm, 'id'>) => Promise<number>;
    getAllRules: () => Promise<GrammarRule[]>;
    saveRuleCloudId: (id: number, cloudId: string) => Promise<void>;
    insertLocalRule: (rule: Omit<GrammarRule, 'id'>) => Promise<number>;
  }
): Promise<CloudSyncSummary> {
  const firestore = getFirebaseDb();
  if (!firestore) {
    throw new Error('FIRESTORE_NOT_CONFIGURED');
  }

  let uploaded = 0;
  let downloaded = 0;

  // 1. Merge Custom Terms
  const [localTerms, cloudTermSnap] = await Promise.all([
    localDb.getAllTerms(),
    getDocs(collection(firestore, 'users', uid, 'customTerms')),
  ]);

  const cloudTermsByWord = new Map<string, { cloudId: string; category: CustomTermCategory }>();
  for (const d of cloudTermSnap.docs) {
    const data = d.data();
    if (typeof data.word === 'string' && data.word.trim()) {
      cloudTermsByWord.set(data.word.trim(), {
        cloudId: d.id,
        category: (data.category || '기타') as CustomTermCategory,
      });
    }
  }

  const localTermsByWord = new Map<string, CustomTerm>();
  const termsToUpload: { localId: number; term: Omit<CustomTerm, 'id' | 'cloudId'> }[] = [];

  for (const local of localTerms) {
    const key = local.word.trim();
    localTermsByWord.set(key, local);
    const cloudMatch = cloudTermsByWord.get(key);
    if (cloudMatch) {
      if (local.id && local.cloudId !== cloudMatch.cloudId) {
        await localDb.saveTermCloudId(local.id, cloudMatch.cloudId);
      }
    } else if (local.id) {
      termsToUpload.push({
        localId: local.id,
        term: { word: key, category: local.category },
      });
    }
  }

  if (termsToUpload.length > 0) {
    const newIds = await pushTermsBatchToCloud(
      uid,
      termsToUpload.map((item) => item.term)
    );
    for (let i = 0; i < termsToUpload.length; i++) {
      await localDb.saveTermCloudId(termsToUpload[i].localId, newIds[i]);
      uploaded++;
    }
  }

  for (const [word, cloud] of cloudTermsByWord.entries()) {
    if (!localTermsByWord.has(word)) {
      await localDb.insertLocalTerm({
        word,
        category: cloud.category,
        cloudId: cloud.cloudId,
        createdAt: new Date(),
      });
      downloaded++;
    }
  }

  // 2. Merge Grammar Rules
  const [localRules, cloudRuleSnap] = await Promise.all([
    localDb.getAllRules(),
    getDocs(collection(firestore, 'users', uid, 'grammarRules')),
  ]);

  const cloudRulesByText = new Map<string, { cloudId: string; enabled: boolean }>();
  for (const d of cloudRuleSnap.docs) {
    const data = d.data();
    if (typeof data.text === 'string' && data.text.trim()) {
      cloudRulesByText.set(data.text.trim(), {
        cloudId: d.id,
        enabled: data.enabled !== false,
      });
    }
  }

  const localRulesByText = new Map<string, GrammarRule>();
  for (const local of localRules) {
    const key = local.text.trim();
    localRulesByText.set(key, local);
    const cloudMatch = cloudRulesByText.get(key);
    if (cloudMatch) {
      if (local.id && local.cloudId !== cloudMatch.cloudId) {
        await localDb.saveRuleCloudId(local.id, cloudMatch.cloudId);
      }
    } else if (local.id) {
      const newCloudId = await pushRuleToCloud(uid, { text: key, enabled: local.enabled });
      if (newCloudId) {
        await localDb.saveRuleCloudId(local.id, newCloudId);
        uploaded++;
      }
    }
  }

  for (const [text, cloud] of cloudRulesByText.entries()) {
    if (!localRulesByText.has(text)) {
      await localDb.insertLocalRule({
        text,
        enabled: cloud.enabled,
        cloudId: cloud.cloudId,
        createdAt: new Date(),
      });
      downloaded++;
    }
  }

  const [finalTerms, finalRules] = await Promise.all([
    localDb.getAllTerms(),
    localDb.getAllRules(),
  ]);

  return {
    uploaded,
    downloaded,
    totalTerms: finalTerms.length,
    totalRules: finalRules.length,
  };
}
