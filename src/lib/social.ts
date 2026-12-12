// Timora Social data layer — real-user Social (phase 5).
// Cross-user tables live in docs/timora-social-phase-migration.sql; the
// client never applies SQL. Reads of other users' profiles go only through
// the safe SECURITY DEFINER functions (get_public_profile(s)) — never
// email or phone. Follow requests use the existing `user_follows` table
// (status pending/accepted, auto-accepted for public accounts by trigger).
// Chat photos upload to the private `chat-photos` bucket; the other
// participant sees them through a signed URL created by the owner.

import { supabase } from './supabase'
import { requireClient } from './data'
import type { Gender, Visibility } from './profile'

export interface PublicProfile {
  id: string
  display_name: string
  username: string | null
  avatar_path: string | null
  is_creator: boolean
  is_verified: boolean
  visibility: Visibility
  bio: string | null
  gender: Gender | null
}

export interface FollowRelation {
  /** My outgoing follow row to them: none / pending / accepted. */
  outgoing: 'none' | 'pending' | 'accepted'
  /** Whether they follow me (accepted). */
  incomingAccepted: boolean
}

export interface FollowRequestRow {
  id: number
  follower_id: string
  following_id: string
  status: 'pending' | 'accepted'
  created_at: string
}

// ---------- People search & public profiles ----------

export async function searchProfiles(
  myId: string,
  q: string,
): Promise<PublicProfile[]> {
  const client = requireClient()
  const query = q.trim()
  if (query.length < 2) return []
  const { data, error } = await client.rpc('search_profiles', { q: query })
  if (error) throw error
  return ((data ?? []) as PublicProfile[]).filter((p) => p.id !== myId)
}

export async function getPublicProfile(userId: string): Promise<PublicProfile | null> {
  const client = requireClient()
  const { data, error } = await client.rpc('get_public_profile', {
    p_user_id: userId,
  })
  if (error) throw error
  const rows = (data ?? []) as PublicProfile[]
  return rows[0] ?? null
}

export async function getPublicProfiles(userIds: string[]): Promise<PublicProfile[]> {
  const client = requireClient()
  if (userIds.length === 0) return []
  const { data, error } = await client.rpc('get_public_profiles', {
    p_user_ids: userIds,
  })
  if (error) throw error
  return (data ?? []) as PublicProfile[]
}

export function profileMap(profiles: PublicProfile[]): Map<string, PublicProfile> {
  return new Map(profiles.map((p) => [p.id, p]))
}

// ---------- Follows & follow requests (user_follows) ----------

export async function getFollowRelation(
  myId: string,
  otherId: string,
): Promise<FollowRelation> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_follows')
    .select('follower_id, status')
    .or(`and(follower_id.eq.${myId},following_id.eq.${otherId}),and(follower_id.eq.${otherId},following_id.eq.${myId})`)
  if (error) throw error
  let outgoing: FollowRelation['outgoing'] = 'none'
  let incomingAccepted = false
  for (const row of (data ?? []) as { follower_id: string; status: string }[]) {
    if (row.follower_id === myId) {
      outgoing = row.status === 'accepted' ? 'accepted' : 'pending'
    } else if (row.status === 'accepted') {
      incomingAccepted = true
    }
  }
  return { outgoing, incomingAccepted }
}

/** Follow (public accounts are accepted at once by trigger; private stay pending). */
export async function followUser(myId: string, otherId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('user_follows')
    .insert({ follower_id: myId, following_id: otherId })
  if (error) throw error
}

/** Unfollow, or cancel my pending request. */
export async function unfollowUser(myId: string, otherId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('user_follows')
    .delete()
    .eq('follower_id', myId)
    .eq('following_id', otherId)
  if (error) throw error
}

export async function listIncomingRequests(myId: string): Promise<FollowRequestRow[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_follows')
    .select('*')
    .eq('following_id', myId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as FollowRequestRow[]
}

export async function listOutgoingPending(myId: string): Promise<FollowRequestRow[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_follows')
    .select('*')
    .eq('follower_id', myId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as FollowRequestRow[]
}

export async function approveRequest(requestId: number, myId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('user_follows')
    .update({ status: 'accepted' })
    .eq('id', requestId)
    .eq('following_id', myId)
  if (error) throw error
}

export async function declineRequest(requestId: number, myId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('user_follows')
    .delete()
    .eq('id', requestId)
    .eq('following_id', myId)
  if (error) throw error
}

export async function countFollowers(userId: string): Promise<number> {
  const client = requireClient()
  const { count, error } = await client
    .from('user_follows')
    .select('id', { count: 'exact', head: true })
    .eq('following_id', userId)
    .eq('status', 'accepted')
  if (error) throw error
  return count ?? 0
}

export async function countFollowing(userId: string): Promise<number> {
  const client = requireClient()
  const { count, error } = await client
    .from('user_follows')
    .select('id', { count: 'exact', head: true })
    .eq('follower_id', userId)
    .eq('status', 'accepted')
  if (error) throw error
  return count ?? 0
}

/** Accepted outgoing follows (ids I follow) — feed source + group member picker. */
export async function listFollowedIds(myId: string): Promise<string[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_follows')
    .select('following_id')
    .eq('follower_id', myId)
    .eq('status', 'accepted')
  if (error) throw error
  return ((data ?? []) as { following_id: string }[]).map((r) => r.following_id)
}

export async function listFollowerIds(myId: string): Promise<string[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_follows')
    .select('follower_id')
    .eq('following_id', myId)
    .eq('status', 'accepted')
  if (error) throw error
  return ((data ?? []) as { follower_id: string }[]).map((r) => r.follower_id)
}

// ---------- Posts & Feed (user_posts / user_post_likes) ----------

export interface UserPost {
  id: number
  author_id: string
  wall_user_id: string | null
  text: string
  /** Object path in the public `post-photos` bucket, or null. */
  photo_path: string | null
  created_at: string
  updated_at: string
}

export interface FeedPost extends UserPost {
  likeCount: number
  likedByMe: boolean
  commentCount: number
}

async function attachLikes(
  myId: string,
  posts: UserPost[],
): Promise<FeedPost[]> {
  if (posts.length === 0) return []
  const client = requireClient()
  const ids = posts.map((p) => p.id)
  const { data, error } = await client
    .from('user_post_likes')
    .select('post_id, user_id')
    .in('post_id', ids)
  if (error) throw error
  const counts = new Map<number, number>()
  const liked = new Set<number>()
  for (const row of (data ?? []) as { post_id: number; user_id: string }[]) {
    counts.set(row.post_id, (counts.get(row.post_id) ?? 0) + 1)
    if (row.user_id === myId) liked.add(row.post_id)
  }
  const { data: commentRows, error: commentError } = await client
    .from('post_comments')
    .select('post_id')
    .in('post_id', ids)
  if (commentError) throw commentError
  const commentCounts = new Map<number, number>()
  for (const row of (commentRows ?? []) as { post_id: number }[]) {
    commentCounts.set(row.post_id, (commentCounts.get(row.post_id) ?? 0) + 1)
  }
  return posts.map((p) => ({
    ...p,
    likeCount: counts.get(p.id) ?? 0,
    likedByMe: liked.has(p.id),
    commentCount: commentCounts.get(p.id) ?? 0,
  }))
}

/** Feed: posts by people I follow (accepted) + my own posts + posts on my wall. */
export async function listFeed(myId: string): Promise<FeedPost[]> {
  const client = requireClient()
  const followed = await listFollowedIds(myId)
  const authors = Array.from(new Set([myId, ...followed]))
  const [byAuthor, onMyWall] = await Promise.all([
    client
      .from('user_posts')
      .select('*')
      .in('author_id', authors)
      .order('created_at', { ascending: false })
      .limit(50),
    client
      .from('user_posts')
      .select('*')
      .eq('wall_user_id', myId)
      .order('created_at', { ascending: false })
      .limit(50),
  ])
  if (byAuthor.error) throw byAuthor.error
  if (onMyWall.error) throw onMyWall.error
  const merged = new Map<number, UserPost>()
  for (const p of ((byAuthor.data ?? []) as UserPost[]).concat(
    (onMyWall.data ?? []) as UserPost[],
  )) {
    merged.set(p.id, p)
  }
  const sorted = [...merged.values()].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )
  return attachLikes(myId, sorted.slice(0, 50))
}

/** Posts on one person's page: their own posts + posts others wrote on their wall. */
export async function listWallPosts(
  myId: string,
  wallUserId: string,
): Promise<FeedPost[]> {
  const client = requireClient()
  const [own, onWall] = await Promise.all([
    client
      .from('user_posts')
      .select('*')
      .eq('author_id', wallUserId)
      .is('wall_user_id', null)
      .order('created_at', { ascending: false })
      .limit(30),
    client
      .from('user_posts')
      .select('*')
      .eq('wall_user_id', wallUserId)
      .order('created_at', { ascending: false })
      .limit(30),
  ])
  if (own.error) throw own.error
  if (onWall.error) throw onWall.error
  const merged = new Map<number, UserPost>()
  for (const p of ((own.data ?? []) as UserPost[]).concat(
    (onWall.data ?? []) as UserPost[],
  )) {
    merged.set(p.id, p)
  }
  const sorted = [...merged.values()].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )
  return attachLikes(myId, sorted)
}

export async function createPost(
  myId: string,
  text: string,
  wallUserId: string | null,
  photoPath: string | null = null,
): Promise<UserPost> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_posts')
    .insert({
      author_id: myId,
      wall_user_id: wallUserId,
      text: text.trim(),
      photo_path: photoPath,
    })
    .select()
    .single()
  if (error) throw error
  return data as UserPost
}

export async function deletePost(postId: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('user_posts').delete().eq('id', postId)
  if (error) throw error
}

// ---------- Post + story photos (public `post-photos` bucket) ----------

export const POST_PHOTOS_BUCKET = 'post-photos'
export const POST_PHOTO_MAX_BYTES = 5 * 1024 * 1024

/** Public URL for a post/story photo object path. */
export function postPhotoUrl(path: string | null | undefined): string | null {
  if (!path) return null
  const client = requireClient()
  return client.storage.from(POST_PHOTOS_BUCKET).getPublicUrl(path).data.publicUrl
}

/** Upload one image for a post or a story; returns the stored object path. */
export async function uploadPostPhoto(
  userId: string,
  file: File,
  kind: 'post' | 'story',
): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('not-image')
  if (file.size > POST_PHOTO_MAX_BYTES) throw new Error('too-big')
  const client = requireClient()
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
  const path = `${userId}/${kind}-${Date.now()}.${ext}`
  const { error } = await client.storage
    .from(POST_PHOTOS_BUCKET)
    .upload(path, file, { upsert: false, contentType: file.type })
  if (error) throw error
  return path
}

export async function deletePostPhoto(path: string): Promise<void> {
  const client = requireClient()
  await client.storage.from(POST_PHOTOS_BUCKET).remove([path])
}

// ---------- Stories (user_stories, shown for 24h) ----------

export interface UserStory {
  id: string
  user_id: string
  photo_path: string
  caption: string | null
  created_at: string
}

/** Stories from the last 24h by me + people I follow (accepted). */
export async function listStories(myId: string): Promise<UserStory[]> {
  const client = requireClient()
  const followed = await listFollowedIds(myId)
  const authors = Array.from(new Set([myId, ...followed]))
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await client
    .from('user_stories')
    .select('*')
    .in('user_id', authors)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return (data ?? []) as UserStory[]
}

export async function createStory(
  myId: string,
  photoPath: string,
  caption: string | null,
): Promise<UserStory> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_stories')
    .insert({
      user_id: myId,
      photo_path: photoPath,
      caption: caption?.trim() || null,
    })
    .select()
    .single()
  if (error) throw error
  return data as UserStory
}

export async function deleteStory(storyId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('user_stories').delete().eq('id', storyId)
  if (error) throw error
}

export async function likePost(postId: number, myId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('user_post_likes')
    .insert({ post_id: postId, user_id: myId })
  if (error) throw error
}

export async function unlikePost(postId: number, myId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('user_post_likes')
    .delete()
    .eq('post_id', postId)
    .eq('user_id', myId)
  if (error) throw error
}

// ---------- Post comments (post_comments) ----------

export interface PostComment {
  id: number
  post_id: number
  user_id: string
  text: string
  created_at: string
}

/** Comments on one post, oldest first. */
export async function listComments(postId: number): Promise<PostComment[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('post_comments')
    .select('*')
    .eq('post_id', postId)
    .order('created_at', { ascending: true })
    .limit(100)
  if (error) throw error
  return (data ?? []) as PostComment[]
}

export async function addComment(
  postId: number,
  myId: string,
  text: string,
): Promise<PostComment> {
  const client = requireClient()
  const { data, error } = await client
    .from('post_comments')
    .insert({ post_id: postId, user_id: myId, text: text.trim() })
    .select()
    .single()
  if (error) throw error
  return data as PostComment
}

/** Delete a comment: allowed for its author or the post's author (RLS). */
export async function deleteComment(commentId: number): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('post_comments')
    .delete()
    .eq('id', commentId)
  if (error) throw error
}

// ---------- Direct messages (dm_threads / dm_messages) ----------

export interface DmThread {
  id: number
  user_a: string
  user_b: string
  created_at: string
}

export interface ChatMessage {
  id: number
  thread_id?: number
  group_id?: number
  sender_id: string
  kind: 'text' | 'photo' | 'sticker'
  text: string | null
  photo_path: string | null
  sticker: string | null
  created_at: string
}

export function dmPeerId(thread: DmThread, myId: string): string {
  return thread.user_a === myId ? thread.user_b : thread.user_a
}

export async function listDmThreads(myId: string): Promise<DmThread[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('dm_threads')
    .select('*')
    .or(`user_a.eq.${myId},user_b.eq.${myId}`)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as DmThread[]
}

/** Last DM message per thread (for the Messages list preview). */
export async function listRecentDmMessages(
  threadIds: number[],
): Promise<Map<number, ChatMessage>> {
  const client = requireClient()
  const out = new Map<number, ChatMessage>()
  if (threadIds.length === 0) return out
  const { data, error } = await client
    .from('dm_messages')
    .select('*')
    .in('thread_id', threadIds)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  for (const m of (data ?? []) as ChatMessage[]) {
    if (m.thread_id !== undefined && !out.has(m.thread_id)) {
      out.set(m.thread_id, m)
    }
  }
  return out
}

export async function getOrCreateDmThread(
  myId: string,
  peerId: string,
): Promise<DmThread> {
  const client = requireClient()
  const { data, error } = await client
    .from('dm_threads')
    .select('*')
    .or(
      `and(user_a.eq.${myId},user_b.eq.${peerId}),and(user_a.eq.${peerId},user_b.eq.${myId})`,
    )
    .maybeSingle()
  if (error) throw error
  if (data) return data as DmThread
  // Canonical order (user_a < user_b) — enforced by the CHECK constraint.
  const [a, b] = [myId, peerId].sort()
  const { data: created, error: insertError } = await client
    .from('dm_threads')
    .insert({ user_a: a, user_b: b })
    .select()
    .single()
  if (!insertError) return created as DmThread
  // The peer created it at the same moment: re-read it.
  const retry = await client
    .from('dm_threads')
    .select('*')
    .or(
      `and(user_a.eq.${myId},user_b.eq.${peerId}),and(user_a.eq.${peerId},user_b.eq.${myId})`,
    )
    .maybeSingle()
  if (retry.error || !retry.data) throw insertError
  return retry.data as DmThread
}

export async function listDmMessages(threadId: number): Promise<ChatMessage[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('dm_messages')
    .select('*')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(200)
  if (error) throw error
  return (data ?? []) as ChatMessage[]
}

export async function sendDmMessage(
  threadId: number,
  myId: string,
  msg: { kind: 'text' | 'photo' | 'sticker'; text?: string | null; photoPath?: string | null; sticker?: string | null },
): Promise<ChatMessage> {
  const client = requireClient()
  const { data, error } = await client
    .from('dm_messages')
    .insert({
      thread_id: threadId,
      sender_id: myId,
      kind: msg.kind,
      text: msg.text?.trim() ? msg.text.trim() : null,
      photo_path: msg.photoPath ?? null,
      sticker: msg.sticker ?? null,
    })
    .select()
    .single()
  if (error) throw error
  return data as ChatMessage
}

export async function deleteDmMessage(messageId: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('dm_messages').delete().eq('id', messageId)
  if (error) throw error
}

// ---------- Groups (user_groups / user_group_members / group_messages) ----------

export interface UserGroup {
  id: number
  owner_id: string
  name: string
  emoji: string | null
  description: string | null
  created_at: string
  updated_at: string
}

export async function listMyGroups(myId: string): Promise<UserGroup[]> {
  const client = requireClient()
  const [owned, memberOf] = await Promise.all([
    client.from('user_groups').select('*').eq('owner_id', myId),
    client
      .from('user_group_members')
      .select('group_id')
      .eq('user_id', myId),
  ])
  if (owned.error) throw owned.error
  if (memberOf.error) throw memberOf.error
  const ids = new Set(
    ((memberOf.data ?? []) as { group_id: number }[]).map((r) => r.group_id),
  )
  let groups = (owned.data ?? []) as UserGroup[]
  const missing = [...ids].filter((id) => !groups.some((g) => g.id === id))
  if (missing.length > 0) {
    const { data, error } = await client
      .from('user_groups')
      .select('*')
      .in('id', missing)
    if (error) throw error
    groups = groups.concat((data ?? []) as UserGroup[])
  }
  return groups.sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function createGroup(
  myId: string,
  input: { name: string; emoji: string | null; description: string | null },
  memberIds: string[],
): Promise<UserGroup> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_groups')
    .insert({
      owner_id: myId,
      name: input.name.trim(),
      emoji: input.emoji?.trim() || null,
      description: input.description?.trim() ? input.description.trim() : null,
    })
    .select()
    .single()
  if (error) throw error
  const group = data as UserGroup
  // The owner is a member too, so group chat RLS works for them.
  const members = Array.from(new Set([myId, ...memberIds])).map((user_id) => ({
    group_id: group.id,
    user_id,
  }))
  const { error: memberError } = await client
    .from('user_group_members')
    .insert(members)
  if (memberError) throw memberError
  return group
}

export async function updateGroup(
  groupId: number,
  patch: { name?: string; emoji?: string | null; description?: string | null },
): Promise<UserGroup> {
  const client = requireClient()
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.emoji !== undefined) row.emoji = patch.emoji?.trim() || null
  if (patch.description !== undefined)
    row.description = patch.description?.trim() ? patch.description.trim() : null
  const { data, error } = await client
    .from('user_groups')
    .update(row)
    .eq('id', groupId)
    .select()
    .single()
  if (error) throw error
  return data as UserGroup
}

export async function deleteGroup(groupId: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('user_groups').delete().eq('id', groupId)
  if (error) throw error
}

export async function listGroupMembers(groupId: number): Promise<string[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('user_group_members')
    .select('user_id')
    .eq('group_id', groupId)
  if (error) throw error
  return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id)
}

export async function addGroupMember(groupId: number, userId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('user_group_members')
    .insert({ group_id: groupId, user_id: userId })
  if (error) throw error
}

export async function removeGroupMember(groupId: number, userId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('user_group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId)
  if (error) throw error
}

export async function listGroupMessages(groupId: number): Promise<ChatMessage[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('group_messages')
    .select('*')
    .eq('group_id', groupId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(200)
  if (error) throw error
  return (data ?? []) as ChatMessage[]
}

/** Last group message per group (for the Messages list preview). */
export async function listRecentGroupMessages(
  groupIds: number[],
): Promise<Map<number, ChatMessage>> {
  const client = requireClient()
  const out = new Map<number, ChatMessage>()
  if (groupIds.length === 0) return out
  const { data, error } = await client
    .from('group_messages')
    .select('*')
    .in('group_id', groupIds)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  for (const m of (data ?? []) as ChatMessage[]) {
    if (m.group_id !== undefined && !out.has(m.group_id)) {
      out.set(m.group_id, m)
    }
  }
  return out
}

export async function sendGroupMessage(
  groupId: number,
  myId: string,
  msg: { kind: 'text' | 'photo' | 'sticker'; text?: string | null; photoPath?: string | null; sticker?: string | null },
): Promise<ChatMessage> {
  const client = requireClient()
  const { data, error } = await client
    .from('group_messages')
    .insert({
      group_id: groupId,
      sender_id: myId,
      kind: msg.kind,
      text: msg.text?.trim() ? msg.text.trim() : null,
      photo_path: msg.photoPath ?? null,
      sticker: msg.sticker ?? null,
    })
    .select()
    .single()
  if (error) throw error
  return data as ChatMessage
}

export async function deleteGroupMessage(messageId: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('group_messages').delete().eq('id', messageId)
  if (error) throw error
}

// ---------- Chat photos (chat-photos bucket, private) ----------

export const CHAT_PHOTO_MAX_BYTES = 5 * 1024 * 1024

/** Upload a phone photo for a chat message; returns the stored object path. */
export async function uploadChatPhoto(myId: string, file: File): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.')
  if (file.size > CHAT_PHOTO_MAX_BYTES) {
    throw new Error('photo-too-large')
  }
  const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60) || 'photo'
  const path = `${myId}/${Date.now()}-${safeName}`
  const { error } = await supabase.storage
    .from('chat-photos')
    .upload(path, file, { contentType: file.type || undefined })
  if (error) throw error
  return path
}

/** A signed URL so the other participant can view the photo. */
export async function signedPhotoUrl(path: string): Promise<string | null> {
  if (!supabase) return null
  const { data, error } = await supabase.storage
    .from('chat-photos')
    .createSignedUrl(path, 3600)
  if (error || !data) return null
  return data.signedUrl
}

// ---------- Account verification requests ----------
// Anyone can ask for the gold check (Settings → My account). Requests
// land in `verification_requests`; only the creator account can list
// and review them, through the SECURITY DEFINER RPCs
// list_verification_requests / review_verification_request. Approving
// sets profiles.is_verified — the Creator/Professional pills stay
// tied to is_creator only.

export type VerificationStatus = 'pending' | 'approved' | 'rejected'

export interface VerificationRequest {
  id: number
  user_id: string
  message: string
  status: VerificationStatus
  created_at: string
  reviewed_at: string | null
}

/** My latest verification request, or null if I never sent one. */
export async function getMyVerificationRequest(
  myId: string,
): Promise<VerificationRequest | null> {
  const client = requireClient()
  const { data, error } = await client
    .from('verification_requests')
    .select('*')
    .eq('user_id', myId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as VerificationRequest | null) ?? null
}

export async function requestVerification(
  myId: string,
  message: string,
): Promise<VerificationRequest> {
  const client = requireClient()
  const { data, error } = await client
    .from('verification_requests')
    .insert({ user_id: myId, message: message.trim() })
    .select()
    .single()
  if (error) throw error
  return data as VerificationRequest
}

export interface VerificationRequestAdmin {
  id: number
  user_id: string
  display_name: string
  username: string | null
  avatar_path: string | null
  message: string
  status: VerificationStatus
  created_at: string
}

/** Creator only — the RPC raises 'not allowed' for anyone else. */
export async function listVerificationRequests(): Promise<
  VerificationRequestAdmin[]
> {
  const client = requireClient()
  const { data, error } = await client.rpc('list_verification_requests')
  if (error) throw error
  return (data ?? []) as VerificationRequestAdmin[]
}

/** Creator only — approve grants the gold check (is_verified). */
export async function reviewVerificationRequest(
  requestId: number,
  approve: boolean,
): Promise<void> {
  const client = requireClient()
  const { error } = await client.rpc('review_verification_request', {
    request_id: requestId,
    approve,
  })
  if (error) throw error
}

// ---------- Stickers (24-pack, emoji — no storage needed) ----------

export const STICKERS: string[] = [
  '😀', '😂', '😍', '🥰', '😎', '🤔', '😢', '😡',
  '🥳', '🤩', '😴', '🤯', '😭', '🙏', '👍', '👏',
  '🔥', '💯', '🎉', '❤️', '💙', '💚', '🌸', '⭐',
]
