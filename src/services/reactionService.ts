import 'expo-sqlite/localStorage/install';
import { supabase } from '@/lib/supabase';

export type ReactionType = 'like' | 'dislike';

const DEVICE_STORAGE_KEY = 'jc_device_uuid';
const reactionKey = (newsId: string) => `jc_reaction_${newsId}`;

function getOrCreateDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!id) {
      id = `dev_${Math.random().toString(36).substring(2, 11)}${Date.now().toString(36)}`;
      localStorage.setItem(DEVICE_STORAGE_KEY, id);
    }
    return id;
  } catch {
    return 'dev_anonymous';
  }
}

/**
 * Obtém a reação salva localmente pelo usuário para uma notícia específica.
 */
export function getUserReaction(newsId: string): ReactionType | null {
  if (!newsId) return null;
  try {
    const saved = localStorage.getItem(reactionKey(newsId));
    return saved === 'like' || saved === 'dislike' ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Salva a reação do usuário localmente e sincroniza com o Supabase
 * usando a mesma RPC e tabela do portal web.
 */
export async function toggleReaction(
  newsId: string,
  newReaction: ReactionType
): Promise<{ success: boolean; reaction: ReactionType | null }> {
  if (!newsId) return { success: false, reaction: null };

  const currentReaction = getUserReaction(newsId);
  const targetReaction: ReactionType | null = currentReaction === newReaction ? null : newReaction;
  const deviceId = getOrCreateDeviceId();

  // 1. Atualização otimista local
  try {
    if (targetReaction) {
      localStorage.setItem(reactionKey(newsId), targetReaction);
    } else {
      localStorage.removeItem(reactionKey(newsId));
    }
  } catch (e) {
    console.warn('Erro ao salvar reação localmente:', e);
  }

  // 2. Sincronização com o Supabase
  try {
    const { error: rpcError } = await supabase.rpc('record_news_reaction', {
      p_news_id: newsId,
      p_reaction: targetReaction,
      p_prev_reaction: currentReaction,
      p_device_id: deviceId,
    });

    if (rpcError) {
      if (targetReaction) {
        await supabase
          .from('news_reactions')
          .upsert(
            { news_id: newsId, device_id: deviceId, reaction_type: targetReaction },
            { onConflict: 'news_id,device_id' }
          );
      } else {
        await supabase
          .from('news_reactions')
          .delete()
          .match({ news_id: newsId, device_id: deviceId });
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('Não foi possível sincronizar a reação com o banco:', message);
  }

  return { success: true, reaction: targetReaction };
}
