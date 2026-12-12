// Social tab — Phase 5.
// Real-user Social: @username search, follow / follow requests for
// private accounts, profile pages with counts + creator marks, posts and
// a Feed, direct + group chats, groups with editable members, and a
// Requests list. Follow-request notifications surface in the header bell
// (Shell) and as a banner here naming the requester.

import { useEffect, useRef, useState } from 'react'
import { useLang } from '../lib/lang'
import { genderLabel } from '../lib/profile'
import {
  approveRequest,
  addComment,
  createGroup,
  createPost,
  createStory,
  declineRequest,
  deleteGroup,
  deleteComment,
  deletePost,
  deletePostPhoto,
  deleteStory,
  dmPeerId,
  followUser,
  getOrCreateDmThread,
  getPublicProfile,
  getPublicProfiles,
  listDmThreads,
  listFeed,
  listFollowedIds,
  listGroupMembers,
  listIncomingRequests,
  listMyGroups,
  listOutgoingPending,
  listRecentDmMessages,
  listRecentGroupMessages,
  listStories,
  listWallPosts,
  postPhotoUrl,
  removeGroupMember,
  addGroupMember,
  countFollowers,
  countFollowing,
  getFollowRelation,
  likePost,
  listComments,
  searchProfiles,
  unfollowUser,
  unlikePost,
  updateGroup,
  uploadPostPhoto,
  POST_PHOTO_MAX_BYTES,
  type DmThread,
  type FeedPost,
  type FollowRequestRow,
  type FollowRelation,
  type PostComment,
  type PublicProfile,
  type UserGroup,
  type UserStory,
} from '../lib/social'
import SocialChat, { chatPreviewText } from './SocialChat'
import type { ChatMessage } from '../lib/social'

type Segment = 'feed' | 'people' | 'messages' | 'groups'

type View =
  | { name: 'main' }
  | { name: 'profile'; userId: string }
  | { name: 'dm'; threadId: number; peer: PublicProfile }
  | { name: 'groupChat'; group: UserGroup }
  | { name: 'groupDetail'; group: UserGroup }
  | { name: 'requests' }

// Shared photo picker for post / wall / story composers: one image, max
// 5 MB, with a preview. The parent uploads the file when publishing.
function usePhotoPicker() {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const choose = (f: File | undefined) => {
    if (!f) return
    if (!f.type.startsWith('image/')) {
      setErrorKey('social.photoNotImage')
      return
    }
    if (f.size > POST_PHOTO_MAX_BYTES) {
      setErrorKey('social.photoTooBig')
      return
    }
    setErrorKey(null)
    if (preview) URL.revokeObjectURL(preview)
    setFile(f)
    setPreview(URL.createObjectURL(f))
  }

  const clear = () => {
    setFile(null)
    if (preview) URL.revokeObjectURL(preview)
    setPreview(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  return { file, preview, errorKey, inputRef, choose, clear }
}

function PhotoPickerUI({ picker }: { picker: ReturnType<typeof usePhotoPicker> }) {
  const { t } = useLang()
  return (
    <div>
      {picker.errorKey && <div className="error-box">{t(picker.errorKey)}</div>}
      <input
        ref={picker.inputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => picker.choose(e.target.files?.[0])}
      />
      {picker.preview ? (
        <div>
          <img className="post-photo-preview" src={picker.preview} alt="" />
          <button
            type="button"
            className="link-btn"
            onClick={() => picker.clear()}
          >
            {t('social.removePhoto')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn secondary"
          onClick={() => picker.inputRef.current?.click()}
        >
          📷 {t('social.addPhoto')}
        </button>
      )}
    </div>
  )
}

// Stories tray: one circle per person with a story from the last 24h
// (mine first, with a + to add one), tap a circle to watch their stories.
function StoriesTray({ userId }: { userId: string }) {
  const { t } = useLang()
  const [stories, setStories] = useState<UserStory[]>([])
  const [authors, setAuthors] = useState<Map<string, PublicProfile>>(new Map())
  const [loading, setLoading] = useState(true)
  const [composing, setComposing] = useState(false)
  const [viewerUserId, setViewerUserId] = useState<string | null>(null)

  async function load(): Promise<void> {
    setLoading(true)
    try {
      const list = await listStories(userId)
      setStories(list)
      const ids = Array.from(new Set(list.map((s) => s.user_id)))
      if (ids.length > 0) {
        const profiles = await getPublicProfiles(ids)
        setAuthors(new Map(profiles.map((p) => [p.id, p])))
      } else {
        setAuthors(new Map())
      }
    } catch {
      /* tray is best-effort; the feed still works without it */
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  const byUser = new Map<string, UserStory[]>()
  for (const s of stories) {
    const arr = byUser.get(s.user_id) ?? []
    arr.push(s)
    byUser.set(s.user_id, arr)
  }
  const userIds = [userId, ...[...byUser.keys()].filter((id) => id !== userId)]

  return (
    <div className="card">
      <div className="story-tray">
        {userIds.map((id) => {
          const mine = id === userId
          const mineStories = byUser.get(id) ?? []
          const first = mineStories[0]
          const author = authors.get(id)
          const photo = first ? postPhotoUrl(first.photo_path) : null
          return (
            <button
              key={id}
              type="button"
              className="story-circle-btn"
              onClick={() => {
                if (mine && mineStories.length === 0) setComposing(true)
                else if (mineStories.length > 0) setViewerUserId(id)
                else setComposing(true)
              }}
            >
              <span className={`story-ring ${mineStories.length > 0 ? 'has-story' : ''}`}>
                {photo ? (
                  <img className="story-thumb" src={photo} alt="" />
                ) : (
                  <span className="story-thumb-placeholder">
                    {(author?.display_name ?? '?').slice(0, 1).toUpperCase()}
                  </span>
                )}
                {mine && <span className="story-add-badge">+</span>}
              </span>
              <span className="story-name">
                {mine ? t('social.yourStory') : (author?.display_name ?? t('social.unknownUser'))}
              </span>
            </button>
          )
        })}
      </div>
      {loading && <p className="muted">{t('common.loading')}</p>}
      {composing && (
        <StoryComposer
          userId={userId}
          onDone={() => {
            setComposing(false)
            void load()
          }}
          onCancel={() => setComposing(false)}
        />
      )}
      {viewerUserId && (
        <StoryViewer
          userId={userId}
          stories={byUser.get(viewerUserId) ?? []}
          author={authors.get(viewerUserId)}
          onClose={() => setViewerUserId(null)}
          onChanged={() => {
            setViewerUserId(null)
            void load()
          }}
        />
      )}
    </div>
  )
}

function StoryComposer({
  userId,
  onDone,
  onCancel,
}: {
  userId: string
  onDone: () => void
  onCancel: () => void
}) {
  const { t } = useLang()
  const picker = usePhotoPicker()
  const [caption, setCaption] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorKey, setErrorKey] = useState<string | null>(null)

  async function publish(): Promise<void> {
    if (!picker.file || busy) return
    setBusy(true)
    setErrorKey(null)
    try {
      const path = await uploadPostPhoto(userId, picker.file, 'story')
      await createStory(userId, path, caption || null)
      onDone()
    } catch {
      setErrorKey('common.saveError')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ marginTop: 10 }}>
      {errorKey && <div className="error-box">{t(errorKey)}</div>}
      <PhotoPickerUI picker={picker} />
      <div className="field" style={{ marginTop: 8 }}>
        <input
          className="text-input"
          type="text"
          value={caption}
          maxLength={200}
          placeholder={t('social.storyCaption')}
          aria-label={t('social.storyCaption')}
          onChange={(e) => setCaption(e.target.value)}
        />
      </div>
      <button
        type="button"
        className="btn"
        disabled={busy || !picker.file}
        onClick={() => void publish()}
      >
        {t('social.publishStory')}
      </button>
      <button type="button" className="btn ghost" onClick={onCancel}>
        {t('common.cancel')}
      </button>
    </div>
  )
}

function StoryViewer({
  userId,
  stories,
  author,
  onClose,
  onChanged,
}: {
  userId: string
  stories: UserStory[]
  author: PublicProfile | undefined
  onClose: () => void
  onChanged: () => void
}) {
  const { t } = useLang()
  const [index, setIndex] = useState(0)
  const [deleting, setDeleting] = useState(false)
  const story = stories[index]
  if (!story) return null
  const mine = story.user_id === userId
  const photo = postPhotoUrl(story.photo_path)

  async function handleDelete(): Promise<void> {
    if (!mine) return
    if (!deleting) {
      setDeleting(true)
      return
    }
    try {
      await deleteStory(story.id)
      if (story.photo_path) void deletePostPhoto(story.photo_path)
      onChanged()
    } catch {
      setDeleting(false)
    }
  }

  return (
    <div className="story-viewer" role="dialog" aria-label={author?.display_name ?? ''}>
      <div className="story-viewer-top">
        <span className="story-viewer-author">
          {author?.display_name ?? t('social.unknownUser')}
          {(author?.is_creator || author?.is_verified) && <span className="verified-check">✓</span>}
        </span>
        <button type="button" className="story-viewer-close" onClick={onClose} aria-label={t('common.close')}>
          ✕
        </button>
      </div>
      {photo && <img className="story-viewer-photo" src={photo} alt="" />}
      {story.caption && <p className="story-viewer-caption">{story.caption}</p>}
      <div className="story-viewer-nav">
        <button
          type="button"
          className="btn secondary"
          disabled={index === 0}
          onClick={() => {
            setIndex((i) => Math.max(0, i - 1))
            setDeleting(false)
          }}
        >
          ‹
        </button>
        <span className="muted">
          {index + 1} / {stories.length}
        </span>
        <button
          type="button"
          className="btn secondary"
          disabled={index === stories.length - 1}
          onClick={() => {
            setIndex((i) => Math.min(stories.length - 1, i + 1))
            setDeleting(false)
          }}
        >
          ›
        </button>
      </div>
      {mine && (
        <button type="button" className="btn danger" onClick={() => void handleDelete()}>
          {deleting ? t('common.confirmDelete') : t('social.deleteStory')}
        </button>
      )}
    </div>
  )
}

export default function SocialTab({
  userId,
  requestsNonce,
  remindersOn = true,
}: {
  userId: string
  requestsNonce?: number
  remindersOn?: boolean
}) {
  const { t } = useLang()
  const [view, setView] = useState<View>({ name: 'main' })
  const [segment, setSegment] = useState<Segment>('feed')
  const [incoming, setIncoming] = useState<FollowRequestRow[]>([])
  const [incomingProfiles, setIncomingProfiles] = useState<Map<string, PublicProfile>>(
    new Map(),
  )

  async function loadIncoming(): Promise<void> {
    try {
      const rows = await listIncomingRequests(userId)
      setIncoming(rows)
      if (rows.length > 0) {
        const profiles = await getPublicProfiles(rows.map((r) => r.follower_id))
        setIncomingProfiles(new Map(profiles.map((p) => [p.id, p])))
      } else {
        setIncomingProfiles(new Map())
      }
    } catch {
      /* banner is best-effort */
    }
  }

  useEffect(() => {
    void loadIncoming()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  // The header bell's request rows open the Requests list.
  useEffect(() => {
    if (requestsNonce !== undefined && requestsNonce > 0) {
      setView({ name: 'requests' })
      void loadIncoming()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestsNonce])

  function openProfile(id: string): void {
    setView({ name: 'profile', userId: id })
  }

  if (view.name === 'dm') {
    return (
      <SocialChat
        userId={userId}
        remindersOn={remindersOn}
        kind="dm"
        threadId={view.threadId}
        title={view.peer.display_name}
        subtitle={view.peer.username ? `@${view.peer.username}` : undefined}
        onBack={() => setView({ name: 'main' })}
      />
    )
  }

  if (view.name === 'groupChat') {
    return (
      <GroupChatView
        userId={userId}
        remindersOn={remindersOn}
        group={view.group}
        onBack={() => setView({ name: 'main' })}
      />
    )
  }

  if (view.name === 'profile') {
    return (
      <ProfileView
        userId={userId}
        profileId={view.userId}
        onBack={() => setView({ name: 'main' })}
        onOpenDm={async (peer) => {
          try {
            const thread = await getOrCreateDmThread(userId, peer.id)
            setView({ name: 'dm', threadId: thread.id, peer })
          } catch {
            /* thread creation is best-effort here */
          }
        }}
      />
    )
  }

  if (view.name === 'groupDetail') {
    return (
      <GroupDetailView
        userId={userId}
        group={view.group}
        onBack={() => setView({ name: 'main' })}
        onOpenChat={(group) => setView({ name: 'groupChat', group })}
        onDeleted={() => setView({ name: 'main' })}
      />
    )
  }

  if (view.name === 'requests') {
    return (
      <RequestsView
        userId={userId}
        onBack={() => {
          setView({ name: 'main' })
          void loadIncoming()
        }}
        onOpenProfile={openProfile}
      />
    )
  }

  return (
    <div>
      <h2 style={{ margin: '4px 0 14px' }}>{t('tabs.social')}</h2>

      {incoming.length > 0 && (
        <button
          type="button"
          className="social-banner"
          onClick={() => setView({ name: 'requests' })}
        >
          👥{' '}
          {incoming.length === 1
            ? t('social.requestBannerOne').replace(
                '{name}',
                incomingProfiles.get(incoming[0].follower_id)?.display_name ??
                  incoming[0].follower_id,
              )
            : t('social.requestBannerMany').replace(
                '{count}',
                String(incoming.length),
              )}
        </button>
      )}

      <div className="segmented" style={{ marginBottom: 14 }}>
        {(
          [
            ['feed', 'social.feed'],
            ['people', 'social.people'],
            ['messages', 'social.messages'],
            ['groups', 'social.groups'],
          ] as [Segment, string][]
        ).map(([id, labelKey]) => (
          <button
            key={id}
            type="button"
            className={segment === id ? 'selected' : ''}
            onClick={() => setSegment(id)}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>

      {segment === 'feed' && (
        <FeedView userId={userId} onOpenProfile={openProfile} />
      )}
      {segment === 'people' && (
        <PeopleView
          userId={userId}
          onOpenProfile={openProfile}
          onOpenDm={async (peer) => {
            try {
              const thread = await getOrCreateDmThread(userId, peer.id)
              setView({ name: 'dm', threadId: thread.id, peer })
            } catch {
              /* ignore */
            }
          }}
        />
      )}
      {segment === 'messages' && (
        <MessagesView
          userId={userId}
          onOpenDm={(thread, peer) =>
            setView({ name: 'dm', threadId: thread.id, peer })
          }
          onOpenGroup={(group) => setView({ name: 'groupChat', group })}
        />
      )}
      {segment === 'groups' && (
        <GroupsView
          userId={userId}
          onOpenDetail={(group) => setView({ name: 'groupDetail', group })}
          onOpenChat={(group) => setView({ name: 'groupChat', group })}
        />
      )}
    </div>
  )
}

// ---------- Shared bits ----------

function CreatorMarks({ profile }: { profile: PublicProfile }) {
  const { t } = useLang()
  // The gold check shows for the creator and for verified accounts;
  // the Creator / Professional pills are creator-only.
  if (!profile.is_creator && !profile.is_verified) return null
  return (
    <span>
      <span className="verified-check">✓</span>
      {profile.is_creator && (
        <>
          {' '}
          <span className="badge-creator">★ {t('creator.badge')}</span>{' '}
          <span className="badge-professional">{t('creator.professional')}</span>
        </>
      )}
    </span>
  )
}

function FollowButton({
  userId,
  profile,
  relation,
  onChanged,
  compact,
}: {
  userId: string
  profile: PublicProfile
  relation: FollowRelation
  onChanged: () => void
  /** Compact (auto-width) inside a person row; full-width on a profile page. */
  compact?: boolean
}) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const compactStyle = compact ? { width: 'auto', padding: '10px 14px' } : undefined

  async function act(fn: () => Promise<void>): Promise<void> {
    setBusy(true)
    try {
      await fn()
      setConfirm(false)
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  if (relation.outgoing === 'accepted') {
    return (
      <button
        type="button"
        className="btn secondary"
        style={compactStyle}
        disabled={busy}
        onClick={() => {
          if (confirm) void act(() => unfollowUser(userId, profile.id))
          else setConfirm(true)
        }}
      >
        {confirm ? t('social.unfollowConfirm') : `✓ ${t('social.following')}`}
      </button>
    )
  }
  if (relation.outgoing === 'pending') {
    return (
      <button
        type="button"
        className="btn secondary"
        style={compactStyle}
        disabled={busy}
        onClick={() => {
          if (confirm) void act(() => unfollowUser(userId, profile.id))
          else setConfirm(true)
        }}
      >
        {confirm ? t('social.cancelRequestConfirm') : t('social.requested')}
      </button>
    )
  }
  return (
    <button
      type="button"
      className="btn"
      style={compactStyle}
      disabled={busy}
      onClick={() => void act(() => followUser(userId, profile.id))}
    >
      {profile.visibility === 'private' ? t('social.request') : t('social.follow')}
    </button>
  )
}

function PostCard({
  userId,
  post,
  author,
  onOpenProfile,
  onDeleted,
}: {
  userId: string
  post: FeedPost
  author: PublicProfile | undefined
  onOpenProfile: (id: string) => void
  onDeleted: (id: number) => void
}) {
  const { t } = useLang()
  const [liked, setLiked] = useState(post.likedByMe)
  const [count, setCount] = useState(post.likeCount)
  const [deleting, setDeleting] = useState(false)
  const [showComments, setShowComments] = useState(false)
  const [comments, setComments] = useState<PostComment[]>([])
  const [commentAuthors, setCommentAuthors] = useState<
    Map<string, PublicProfile>
  >(new Map())
  const [commentsLoaded, setCommentsLoaded] = useState(false)
  const [commentsError, setCommentsError] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [sendingComment, setSendingComment] = useState(false)
  const [commentCount, setCommentCount] = useState(post.commentCount)

  async function toggleLike(): Promise<void> {
    const next = !liked
    setLiked(next)
    setCount((c) => c + (next ? 1 : -1))
    try {
      if (next) await likePost(post.id, userId)
      else await unlikePost(post.id, userId)
    } catch {
      setLiked(!next)
      setCount((c) => c + (next ? -1 : 1))
    }
  }

  async function openComments(): Promise<void> {
    const next = !showComments
    setShowComments(next)
    if (!next || commentsLoaded) return
    setCommentsError(false)
    try {
      const rows = await listComments(post.id)
      setComments(rows)
      setCommentsLoaded(true)
      const ids = Array.from(new Set(rows.map((c) => c.user_id)))
      if (ids.length > 0) {
        const profiles = await getPublicProfiles(ids)
        setCommentAuthors(new Map(profiles.map((p) => [p.id, p])))
      }
    } catch {
      setCommentsError(true)
    }
  }

  async function sendComment(): Promise<void> {
    const text = commentText.trim()
    if (!text || sendingComment) return
    setSendingComment(true)
    setCommentsError(false)
    try {
      const created = await addComment(post.id, userId, text)
      setComments((prev) => [...prev, created])
      setCommentCount((c) => c + 1)
      setCommentText('')
      if (!commentAuthors.has(userId)) {
        const mine = await getPublicProfile(userId)
        if (mine) {
          setCommentAuthors((prev) => new Map(prev).set(userId, mine))
        }
      }
    } catch {
      setCommentsError(true)
    } finally {
      setSendingComment(false)
    }
  }

  async function removeComment(comment: PostComment): Promise<void> {
    try {
      await deleteComment(comment.id)
      setComments((prev) => prev.filter((c) => c.id !== comment.id))
      setCommentCount((c) => Math.max(0, c - 1))
    } catch {
      // Keep the comment visible when the delete fails.
    }
  }

  return (
    <div className="card">
      <button
        type="button"
        className="post-author"
        onClick={() => onOpenProfile(post.author_id)}
      >
        <span className="post-author-name">
          {author?.display_name ?? t('social.unknownUser')}
          {(author?.is_creator || author?.is_verified) && <span className="verified-check">✓</span>}
        </span>
        {author?.username && (
          <span className="post-author-handle">@{author.username}</span>
        )}
      </button>
      {post.wall_user_id && post.wall_user_id !== post.author_id && (
        <p className="muted" style={{ marginTop: 2 }}>
          {t('social.postedOnWall')}
        </p>
      )}
      {post.text && <p className="post-text">{post.text}</p>}
      {post.photo_path && postPhotoUrl(post.photo_path) && (
        <img className="post-photo" src={postPhotoUrl(post.photo_path) ?? ''} alt="" />
      )}
      <div className="row-between">
        <div style={{ display: 'flex', gap: 12 }}>
          <button type="button" className="link-btn" onClick={() => void toggleLike()}>
            {liked ? '❤️' : '🤍'} {count}
          </button>
          <button
            type="button"
            className="link-btn"
            onClick={() => void openComments()}
          >
            💬 {commentCount}
          </button>
        </div>
        {post.author_id === userId && (
          <button
            type="button"
            className="link-btn lb-danger"
            onClick={() => {
              if (deleting) {
                void deletePost(post.id)
                  .then(() => {
                    if (post.photo_path) void deletePostPhoto(post.photo_path)
                    onDeleted(post.id)
                  })
                  .catch(() => setDeleting(false))
              } else {
                setDeleting(true)
              }
            }}
          >
            {deleting ? t('common.confirmDelete') : t('common.delete')}
          </button>
        )}
      </div>
      {showComments && (
        <div className="post-comments">
          {commentsError && (
            <div className="error-box">{t('common.loadError')}</div>
          )}
          {comments.map((c) => {
            const ca = commentAuthors.get(c.user_id)
            const canDelete = c.user_id === userId || post.author_id === userId
            return (
              <div key={c.id} className="comment-row">
                <button
                  type="button"
                  className="comment-author"
                  onClick={() => onOpenProfile(c.user_id)}
                >
                  {ca?.display_name ?? t('social.unknownUser')}
                  {(ca?.is_creator || ca?.is_verified) && <span className="verified-check">✓</span>}
                </button>
                <p className="comment-text">{c.text}</p>
                {canDelete && (
                  <button
                    type="button"
                    className="link-btn lb-danger comment-delete"
                    onClick={() => void removeComment(c)}
                  >
                    {t('common.delete')}
                  </button>
                )}
              </div>
            )
          })}
          <div className="comment-composer">
            <input
              type="text"
              className="field"
              value={commentText}
              maxLength={500}
              placeholder={t('social.writeComment')}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void sendComment()
              }}
            />
            <button
              type="button"
              className="btn-primary"
              disabled={!commentText.trim() || sendingComment}
              onClick={() => void sendComment()}
            >
              {t('aiChat.send')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------- Feed ----------

function FeedView({
  userId,
  onOpenProfile,
}: {
  userId: string
  onOpenProfile: (id: string) => void
}) {
  const { t } = useLang()
  const [posts, setPosts] = useState<FeedPost[]>([])
  const [authors, setAuthors] = useState<Map<string, PublicProfile>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const picker = usePhotoPicker()

  async function load(): Promise<void> {
    setLoading(true)
    setError(false)
    try {
      const list = await listFeed(userId)
      setPosts(list)
      const ids = Array.from(
        new Set(
          list.flatMap((p) => [p.author_id, p.wall_user_id].filter(Boolean) as string[]),
        ),
      )
      const profiles = await getPublicProfiles(ids)
      setAuthors(new Map(profiles.map((p) => [p.id, p])))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  async function handlePost(): Promise<void> {
    const value = text.trim()
    // Text or photo (or both); a photo-only post has empty text.
    if ((!value && !picker.file) || value.length > 500 || busy) return
    setBusy(true)
    try {
      let photoPath: string | null = null
      if (picker.file) photoPath = await uploadPostPhoto(userId, picker.file, 'post')
      const created = await createPost(userId, value, null, photoPath)
      setPosts((prev) => [{ ...created, likeCount: 0, likedByMe: false, commentCount: 0 }, ...prev])
      setText('')
      picker.clear()
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="card">
        <p>{t('common.loading')}</p>
      </div>
    )
  }
  if (error) {
    return (
      <div className="card">
        <p>{t('common.loadError')}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t('common.retry')}
        </button>
      </div>
    )
  }

  return (
    <div>
      <StoriesTray userId={userId} />
      <div className="card">
        <div className="field">
          <textarea
            className="text-input"
            rows={3}
            value={text}
            maxLength={500}
            placeholder={t('social.writePost')}
            aria-label={t('social.writePost')}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <PhotoPickerUI picker={picker} />
        <button
          type="button"
          className="btn"
          disabled={busy || (!text.trim() && !picker.file)}
          onClick={() => void handlePost()}
        >
          {t('social.publish')}
        </button>
      </div>
      {posts.length === 0 ? (
        <div className="card">
          <p>{t('social.noPostsYet')}</p>
        </div>
      ) : (
        posts.map((p) => (
          <PostCard
            key={p.id}
            userId={userId}
            post={p}
            author={authors.get(p.author_id)}
            onOpenProfile={onOpenProfile}
            onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
          />
        ))
      )}
    </div>
  )
}

// ---------- People (search + following) ----------

function PeopleView({
  userId,
  onOpenProfile,
  onOpenDm,
}: {
  userId: string
  onOpenProfile: (id: string) => void
  onOpenDm: (peer: PublicProfile) => void
}) {
  const { t } = useLang()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PublicProfile[]>([])
  const [relations, setRelations] = useState<Map<string, FollowRelation>>(new Map())
  const [searching, setSearching] = useState(false)
  const [followed, setFollowed] = useState<PublicProfile[]>([])
  const [followedLoading, setFollowedLoading] = useState(true)

  useEffect(() => {
    void (async () => {
      try {
        const ids = await listFollowedIds(userId)
        setFollowed(await getPublicProfiles(ids))
      } catch {
        setFollowed([])
      } finally {
        setFollowedLoading(false)
      }
    })()
  }, [userId])

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setResults([])
      setRelations(new Map())
      return
    }
    const id = window.setTimeout(() => {
      setSearching(true)
      void searchProfiles(userId, q)
        .then(async (rows) => {
          setResults(rows)
          const rels = new Map<string, FollowRelation>()
          for (const r of rows) {
            try {
              rels.set(r.id, await getFollowRelation(userId, r.id))
            } catch {
              rels.set(r.id, { outgoing: 'none', incomingAccepted: false })
            }
          }
          setRelations(rels)
        })
        .catch(() => setResults([]))
        .finally(() => setSearching(false))
    }, 400)
    return () => window.clearTimeout(id)
  }, [query, userId])

  async function refreshRelations(): Promise<void> {
    const rels = new Map<string, FollowRelation>()
    for (const r of results) {
      try {
        rels.set(r.id, await getFollowRelation(userId, r.id))
      } catch {
        /* keep previous */
      }
    }
    setRelations(rels)
    try {
      const ids = await listFollowedIds(userId)
      setFollowed(await getPublicProfiles(ids))
    } catch {
      /* ignore */
    }
  }

  return (
    <div>
      <div className="card">
        <div className="field">
          <input
            className="text-input"
            type="text"
            value={query}
            maxLength={60}
            placeholder={t('social.searchPlaceholder')}
            aria-label={t('social.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="hint">{t('social.searchHint')}</div>
        </div>
        {searching && <p className="muted">{t('common.loading')}</p>}
        {query.trim().length >= 2 && !searching && results.length === 0 && (
          <p className="muted">{t('social.noResults')}</p>
        )}
        {results.map((p) => (
          <div key={p.id} className="person-row">
            <button
              type="button"
              className="person-info"
              onClick={() => onOpenProfile(p.id)}
            >
              <span className="person-name">
                {p.display_name}
                {(p.is_creator || p.is_verified) && <span className="verified-check">✓</span>}
              </span>
              {p.username && <span className="person-handle">@{p.username}</span>}
              {p.visibility === 'private' && (
                <span className="chip">🔒 {t('social.private')}</span>
              )}
            </button>
            <FollowButton
              userId={userId}
              profile={p}
              relation={relations.get(p.id) ?? { outgoing: 'none', incomingAccepted: false }}
              onChanged={() => void refreshRelations()}
              compact
            />
          </div>
        ))}
      </div>

      <div className="card">
        <h2>{t('social.followingList')}</h2>
        {followedLoading ? (
          <p className="muted">{t('common.loading')}</p>
        ) : followed.length === 0 ? (
          <p className="muted">{t('social.noFollowingYet')}</p>
        ) : (
          followed.map((p) => (
            <div key={p.id} className="person-row">
              <button
                type="button"
                className="person-info"
                onClick={() => onOpenProfile(p.id)}
              >
                <span className="person-name">
                  {p.display_name}
                  {(p.is_creator || p.is_verified) && <span className="verified-check">✓</span>}
                </span>
                {p.username && <span className="person-handle">@{p.username}</span>}
              </button>
              <button
                type="button"
                className="btn secondary"
                style={{ width: 'auto', padding: '10px 14px' }}
                onClick={() => onOpenDm(p)}
              >
                💬 {t('social.message')}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

// ---------- Messages list ----------

interface ThreadRow {
  key: string
  kind: 'dm' | 'group'
  title: string
  subtitle?: string
  last: ChatMessage | null
  time: string
  thread?: DmThread
  peer?: PublicProfile
  group?: UserGroup
}

function MessagesView({
  userId,
  onOpenDm,
  onOpenGroup,
}: {
  userId: string
  onOpenDm: (thread: DmThread, peer: PublicProfile) => void
  onOpenGroup: (group: UserGroup) => void
}) {
  const { t } = useLang()
  const [rows, setRows] = useState<ThreadRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  async function load(): Promise<void> {
    setLoading(true)
    setError(false)
    try {
      const [threads, groups] = await Promise.all([
        listDmThreads(userId),
        listMyGroups(userId),
      ])
      const peerIds = threads.map((th) => dmPeerId(th, userId))
      const [profiles, dmLast, groupLast] = await Promise.all([
        getPublicProfiles(peerIds),
        listRecentDmMessages(threads.map((th) => th.id)),
        listRecentGroupMessages(groups.map((g) => g.id)),
      ])
      const byId = new Map(profiles.map((p) => [p.id, p]))
      const out: ThreadRow[] = []
      for (const th of threads) {
        const peer = byId.get(dmPeerId(th, userId))
        if (!peer) continue
        const last = dmLast.get(th.id) ?? null
        out.push({
          key: `dm-${th.id}`,
          kind: 'dm',
          title: peer.display_name,
          subtitle: peer.username ? `@${peer.username}` : undefined,
          last,
          time: last?.created_at ?? th.created_at,
          thread: th,
          peer,
        })
      }
      for (const g of groups) {
        const last = groupLast.get(g.id) ?? null
        out.push({
          key: `group-${g.id}`,
          kind: 'group',
          title: `${g.emoji ?? '👥'} ${g.name}`,
          last,
          time: last?.created_at ?? g.created_at,
          group: g,
        })
      }
      out.sort((a, b) => b.time.localeCompare(a.time))
      setRows(out)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  if (loading) {
    return (
      <div className="card">
        <p>{t('common.loading')}</p>
      </div>
    )
  }
  if (error) {
    return (
      <div className="card">
        <p>{t('common.loadError')}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t('common.retry')}
        </button>
      </div>
    )
  }
  if (rows.length === 0) {
    return (
      <div className="card">
        <p>{t('social.noMessagesYet')}</p>
      </div>
    )
  }

  return (
    <div className="card">
      {rows.map((row) => (
        <button
          key={row.key}
          type="button"
          className="settings-bar"
          style={{ marginBottom: 8 }}
          onClick={() => {
            if (row.kind === 'dm' && row.thread && row.peer) onOpenDm(row.thread, row.peer)
            else if (row.group) onOpenGroup(row.group)
          }}
        >
          <span className="bar-icon">{row.kind === 'dm' ? '💬' : '👥'}</span>
          <span className="bar-text">
            <span className="bar-title">{row.title}</span>
            <span className="bar-value" style={{ display: 'block' }}>
              {row.last ? chatPreviewText(row.last) : t('social.noMessagesYet')}
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}

// ---------- Groups ----------

function GroupsView({
  userId,
  onOpenDetail,
  onOpenChat,
}: {
  userId: string
  onOpenDetail: (group: UserGroup) => void
  onOpenChat: (group: UserGroup) => void
}) {
  const { t } = useLang()
  const [groups, setGroups] = useState<UserGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('')
  const [description, setDescription] = useState('')
  const [followed, setFollowed] = useState<PublicProfile[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState(false)

  async function load(): Promise<void> {
    setLoading(true)
    setError(false)
    try {
      setGroups(await listMyGroups(userId))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    void (async () => {
      try {
        const ids = await listFollowedIds(userId)
        setFollowed(await getPublicProfiles(ids))
      } catch {
        setFollowed([])
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  async function handleCreate(): Promise<void> {
    if (!name.trim() || busy) return
    setBusy(true)
    setFormError(false)
    try {
      const group = await createGroup(
        userId,
        { name: name.trim(), emoji: emoji.trim() || null, description: description.trim() || null },
        [...picked],
      )
      setGroups((prev) => [group, ...prev])
      setName('')
      setEmoji('')
      setDescription('')
      setPicked(new Set())
      setShowForm(false)
    } catch {
      setFormError(true)
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="card">
        <p>{t('common.loading')}</p>
      </div>
    )
  }
  if (error) {
    return (
      <div className="card">
        <p>{t('common.loadError')}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t('common.retry')}
        </button>
      </div>
    )
  }

  return (
    <div>
      <div className="card">
        {showForm ? (
          <>
            <h2>{t('social.createGroup')}</h2>
            {formError && <div className="error-box">{t('common.saveError')}</div>}
            <div className="field">
              <input
                className="text-input"
                type="text"
                value={name}
                maxLength={60}
                placeholder={t('social.groupName')}
                aria-label={t('social.groupName')}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <input
                className="text-input"
                type="text"
                value={emoji}
                maxLength={4}
                placeholder={t('social.groupEmoji')}
                aria-label={t('social.groupEmoji')}
                onChange={(e) => setEmoji(e.target.value)}
              />
            </div>
            <div className="field">
              <textarea
                className="text-input"
                rows={2}
                value={description}
                maxLength={200}
                placeholder={t('social.groupDescription')}
                aria-label={t('social.groupDescription')}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            {followed.length > 0 && (
              <div className="field">
                <label>{t('social.addMembers')}</label>
                {followed.map((p) => (
                  <label key={p.id} className="check-row">
                    <input
                      type="checkbox"
                      checked={picked.has(p.id)}
                      onChange={() => {
                        setPicked((prev) => {
                          const next = new Set(prev)
                          if (next.has(p.id)) next.delete(p.id)
                          else next.add(p.id)
                          return next
                        })
                      }}
                    />
                    <span>
                      {p.display_name}
                      {p.username ? ` (@${p.username})` : ''}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <button
              type="button"
              className="btn"
              disabled={busy || !name.trim()}
              onClick={() => void handleCreate()}
            >
              {t('social.createGroup')}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setShowForm(false)}
            >
              {t('common.cancel')}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn"
            onClick={() => setShowForm(true)}
          >
            ＋ {t('social.createGroup')}
          </button>
        )}
      </div>

      {groups.length === 0 ? (
        <div className="card">
          <p>{t('social.noGroupsYet')}</p>
        </div>
      ) : (
        <div className="card">
          {groups.map((g) => (
            <div key={g.id} className="person-row">
              <button
                type="button"
                className="person-info"
                onClick={() => onOpenDetail(g)}
              >
                <span className="person-name">
                  {g.emoji ?? '👥'} {g.name}
                </span>
                {g.description && (
                  <span className="person-handle">{g.description}</span>
                )}
              </button>
              <button
                type="button"
                className="btn secondary"
                style={{ width: 'auto', padding: '10px 14px' }}
                onClick={() => onOpenChat(g)}
              >
                💬 {t('social.openChat')}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- Group detail (members, edit, delete) ----------

function GroupDetailView({
  userId,
  group,
  onBack,
  onOpenChat,
  onDeleted,
}: {
  userId: string
  group: UserGroup
  onBack: () => void
  onOpenChat: (group: UserGroup) => void
  onDeleted: () => void
}) {
  const { t, lang } = useLang()
  const isOwner = group.owner_id === userId
  const [members, setMembers] = useState<PublicProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [followed, setFollowed] = useState<PublicProfile[]>([])
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(group.name)
  const [emoji, setEmoji] = useState(group.emoji ?? '')
  const [description, setDescription] = useState(group.description ?? '')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const chevron = lang === 'ar' ? '›' : '‹'

  async function loadMembers(): Promise<void> {
    setLoading(true)
    setError(false)
    try {
      const ids = await listGroupMembers(group.id)
      setMembers(await getPublicProfiles(ids))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadMembers()
    void (async () => {
      try {
        const ids = await listFollowedIds(userId)
        setFollowed(await getPublicProfiles(ids))
      } catch {
        setFollowed([])
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.id, userId])

  const memberIds = new Set(members.map((m) => m.id))
  const addable = followed.filter((p) => !memberIds.has(p.id))

  async function handleSave(): Promise<void> {
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      await updateGroup(group.id, {
        name: name.trim(),
        emoji: emoji.trim() || null,
        description: description.trim() || null,
      })
      setEditing(false)
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div>
        <button type="button" className="link-btn" onClick={onBack}>
          {chevron} {t('common.back')}
        </button>
        <div className="card">
          <p>{t('common.loading')}</p>
        </div>
      </div>
    )
  }

  return (
    <div>
      <button type="button" className="link-btn" onClick={onBack}>
        {chevron} {t('common.back')}
      </button>
      <div className="card">
        <h2>
          {group.emoji ?? '👥'} {group.name}
        </h2>
        {group.description && <p>{group.description}</p>}
        {error && <div className="error-box">{t('common.loadError')}</div>}
        <button
          type="button"
          className="btn"
          onClick={() => onOpenChat(group)}
        >
          💬 {t('social.openChat')}
        </button>
        {isOwner && (
          <button
            type="button"
            className="btn secondary mt-8"
            onClick={() => setEditing((v) => !v)}
          >
            {t('common.edit')}
          </button>
        )}
        {editing && isOwner && (
          <div className="mt-16">
            <div className="field">
              <input
                className="text-input"
                type="text"
                value={name}
                maxLength={60}
                aria-label={t('social.groupName')}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <input
                className="text-input"
                type="text"
                value={emoji}
                maxLength={4}
                aria-label={t('social.groupEmoji')}
                onChange={(e) => setEmoji(e.target.value)}
              />
            </div>
            <div className="field">
              <textarea
                className="text-input"
                rows={2}
                value={description}
                maxLength={200}
                aria-label={t('social.groupDescription')}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn"
              disabled={busy || !name.trim()}
              onClick={() => void handleSave()}
            >
              {t('common.save')}
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <h2>
          {t('social.members')} ({members.length})
        </h2>
        {members.map((m) => (
          <div key={m.id} className="person-row">
            <span className="person-info">
              <span className="person-name">
                {m.display_name}
                {m.id === group.owner_id && ` (${t('social.groupOwner')})`}
                {(m.is_creator || m.is_verified) && <span className="verified-check">✓</span>}
              </span>
              {m.username && <span className="person-handle">@{m.username}</span>}
            </span>
            {(isOwner || m.id === userId) && m.id !== group.owner_id && (
              <button
                type="button"
                className="link-btn lb-danger"
                onClick={() => {
                  void removeGroupMember(group.id, m.id).then(() => void loadMembers())
                }}
              >
                {m.id === userId ? t('social.leaveGroup') : t('common.delete')}
              </button>
            )}
          </div>
        ))}
        {isOwner && addable.length > 0 && (
          <div className="field mt-16">
            <label>{t('social.addMembers')}</label>
            {addable.map((p) => (
              <div key={p.id} className="person-row">
                <span className="person-info">
                  <span className="person-name">{p.display_name}</span>
                  {p.username && <span className="person-handle">@{p.username}</span>}
                </span>
                <button
                  type="button"
                  className="btn secondary"
                  style={{ width: 'auto', padding: '10px 14px' }}
                  onClick={() => {
                    void addGroupMember(group.id, p.id).then(() => void loadMembers())
                  }}
                >
                  {t('common.add')}
                </button>
              </div>
            ))}
          </div>
        )}
        {isOwner && (
          <button
            type="button"
            className="btn danger mt-16"
            onClick={() => {
              if (confirmDelete) {
                void deleteGroup(group.id)
                  .then(() => onDeleted())
                  .catch(() => setConfirmDelete(false))
              } else {
                setConfirmDelete(true)
              }
            }}
          >
            {confirmDelete ? t('common.confirmDelete') : t('social.deleteGroup')}
          </button>
        )}
      </div>
    </div>
  )
}

// ---------- Group chat (with sender names) ----------

function GroupChatView({
  userId,
  group,
  remindersOn = true,
  onBack,
}: {
  userId: string
  group: UserGroup
  remindersOn?: boolean
  onBack: () => void
}) {
  const [senderNames, setSenderNames] = useState<Map<string, string>>(new Map())

  useEffect(() => {
    void (async () => {
      try {
        const ids = await listGroupMembers(group.id)
        const profiles = await getPublicProfiles(ids)
        setSenderNames(new Map(profiles.map((p) => [p.id, p.display_name])))
      } catch {
        /* names are best-effort */
      }
    })()
  }, [group.id])

  return (
    <SocialChat
      userId={userId}
      remindersOn={remindersOn}
      kind="group"
      groupId={group.id}
      title={`${group.emoji ?? '👥'} ${group.name}`}
      senderNames={senderNames}
      onBack={onBack}
    />
  )
}

// ---------- Profile page ----------

function ProfileView({
  userId,
  profileId,
  onBack,
  onOpenDm,
}: {
  userId: string
  profileId: string
  onBack: () => void
  onOpenDm: (peer: PublicProfile) => void
}) {
  const { t, lang } = useLang()
  const [profile, setProfile] = useState<PublicProfile | null>(null)
  const [relation, setRelation] = useState<FollowRelation | null>(null)
  const [followers, setFollowers] = useState(0)
  const [following, setFollowing] = useState(0)
  const [posts, setPosts] = useState<FeedPost[]>([])
  const [authors, setAuthors] = useState<Map<string, PublicProfile>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const picker = usePhotoPicker()
  const chevron = lang === 'ar' ? '›' : '‹'

  async function load(): Promise<void> {
    setLoading(true)
    setError(false)
    try {
      const [p, rel, fCount, gCount, wall] = await Promise.all([
        getPublicProfile(profileId),
        getFollowRelation(userId, profileId),
        countFollowers(profileId),
        countFollowing(profileId),
        listWallPosts(userId, profileId),
      ])
      setProfile(p)
      setRelation(rel)
      setFollowers(fCount)
      setFollowing(gCount)
      setPosts(wall)
      const ids = Array.from(
        new Set(
          wall.flatMap((x) => [x.author_id, x.wall_user_id].filter(Boolean) as string[]),
        ),
      )
      const profiles = await getPublicProfiles(ids)
      setAuthors(new Map(profiles.map((x) => [x.id, x])))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, userId])

  async function refreshRelation(): Promise<void> {
    try {
      setRelation(await getFollowRelation(userId, profileId))
      setFollowers(await countFollowers(profileId))
      setFollowing(await countFollowing(profileId))
    } catch {
      /* ignore */
    }
  }

  async function handleWallPost(): Promise<void> {
    const value = text.trim()
    if ((!value && !picker.file) || value.length > 500 || busy || !profile) return
    setBusy(true)
    try {
      let photoPath: string | null = null
      if (picker.file) photoPath = await uploadPostPhoto(userId, picker.file, 'post')
      const created = await createPost(userId, value, profile.id, photoPath)
      setPosts((prev) => [{ ...created, likeCount: 0, likedByMe: false, commentCount: 0 }, ...prev])
      setText('')
      picker.clear()
    } finally {
      setBusy(false)
    }
  }

  const canMessage =
    relation !== null && (relation.outgoing === 'accepted' || relation.incomingAccepted)
  const canWriteOnWall =
    profile !== null &&
    (profile.id === userId ||
      profile.visibility === 'public' ||
      relation?.outgoing === 'accepted')

  return (
    <div>
      <button type="button" className="link-btn" onClick={onBack}>
        {chevron} {t('common.back')}
      </button>
      {loading ? (
        <div className="card">
          <p>{t('common.loading')}</p>
        </div>
      ) : error || !profile ? (
        <div className="card">
          <p>{t('common.loadError')}</p>
          <button type="button" className="btn" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <>
          <div className="card">
            <h2>
              {profile.display_name}
              <CreatorMarks profile={profile} />
            </h2>
            {profile.username && <p>@{profile.username}</p>}
            {profile.bio && <p>{profile.bio}</p>}
            {genderLabel(t, profile.gender) && (
              <p>
                {t('account.gender')}: {genderLabel(t, profile.gender)}
              </p>
            )}
            <p>
              <strong>{following}</strong> {t('social.followingCount')} ·{' '}
              <strong>{followers}</strong> {t('social.followersCount')}
            </p>
            {relation?.incomingAccepted && (
              <p>
                <span className="chip">{t('social.followsYou')}</span>
              </p>
            )}
            {profile.id !== userId && relation && (
              <>
                <FollowButton
                  userId={userId}
                  profile={profile}
                  relation={relation}
                  onChanged={() => void refreshRelation()}
                />
                {canMessage && (
                  <button
                    type="button"
                    className="btn secondary mt-8"
                    onClick={() => onOpenDm(profile)}
                  >
                    💬 {t('social.message')}
                  </button>
                )}
              </>
            )}
          </div>

          {canWriteOnWall && (
            <div className="card">
              <div className="field">
                <textarea
                  className="text-input"
                  rows={3}
                  value={text}
                  maxLength={500}
                  placeholder={
                    profile.id === userId
                      ? t('social.writePost')
                      : t('social.writeOnWall')
                  }
                  aria-label={t('social.writeOnWall')}
                  onChange={(e) => setText(e.target.value)}
                />
              </div>
              <PhotoPickerUI picker={picker} />
              <button
                type="button"
                className="btn"
                disabled={busy || (!text.trim() && !picker.file)}
                onClick={() => void handleWallPost()}
              >
                {t('social.publish')}
              </button>
            </div>
          )}

          {posts.length === 0 ? (
            <div className="card">
              <p>{t('social.noPostsYet')}</p>
            </div>
          ) : (
            posts.map((p) => (
              <PostCard
                key={p.id}
                userId={userId}
                post={p}
                author={authors.get(p.author_id)}
                onOpenProfile={() => {
                  /* already on a profile page */
                }}
                onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
              />
            ))
          )}
        </>
      )}
    </div>
  )
}

// ---------- Requests ----------

function RequestsView({
  userId,
  onBack,
  onOpenProfile,
}: {
  userId: string
  onBack: () => void
  onOpenProfile: (id: string) => void
}) {
  const { t, lang } = useLang()
  const [incoming, setIncoming] = useState<FollowRequestRow[]>([])
  const [outgoing, setOutgoing] = useState<FollowRequestRow[]>([])
  const [profiles, setProfiles] = useState<Map<string, PublicProfile>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const chevron = lang === 'ar' ? '›' : '‹'

  async function load(): Promise<void> {
    setLoading(true)
    setError(false)
    try {
      const [inc, out] = await Promise.all([
        listIncomingRequests(userId),
        listOutgoingPending(userId),
      ])
      setIncoming(inc)
      setOutgoing(out)
      const ids = Array.from(
        new Set([
          ...inc.map((r) => r.follower_id),
          ...out.map((r) => r.following_id),
        ]),
      )
      const found = await getPublicProfiles(ids)
      setProfiles(new Map(found.map((p) => [p.id, p])))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  async function act(fn: () => Promise<void>): Promise<void> {
    try {
      await fn()
      await load()
    } catch {
      /* ignore */
    }
  }

  return (
    <div>
      <button type="button" className="link-btn" onClick={onBack}>
        {chevron} {t('common.back')}
      </button>
      <h2 style={{ margin: '4px 0 14px' }}>{t('social.requests')}</h2>
      {loading ? (
        <div className="card">
          <p>{t('common.loading')}</p>
        </div>
      ) : error ? (
        <div className="card">
          <p>{t('common.loadError')}</p>
          <button type="button" className="btn" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <>
          <div className="card">
            <h2>{t('social.incomingRequests')}</h2>
            {incoming.length === 0 ? (
              <p className="muted">{t('social.noIncomingRequests')}</p>
            ) : (
              incoming.map((r) => {
                const p = profiles.get(r.follower_id)
                return (
                  <div key={r.id} className="person-row">
                    <button
                      type="button"
                      className="person-info"
                      onClick={() => onOpenProfile(r.follower_id)}
                    >
                      <span className="person-name">
                        {p?.display_name ?? t('social.unknownUser')}
                        {(p?.is_creator || p?.is_verified) && <span className="verified-check">✓</span>}
                      </span>
                      {p?.username && (
                        <span className="person-handle">@{p.username}</span>
                      )}
                    </button>
                    <span className="row-actions">
                      <button
                        type="button"
                        className="btn"
                        style={{ width: 'auto', padding: '10px 14px' }}
                        onClick={() => void act(() => approveRequest(r.id, userId))}
                      >
                        {t('social.approve')}
                      </button>{' '}
                      <button
                        type="button"
                        className="btn secondary"
                        style={{ width: 'auto', padding: '10px 14px' }}
                        onClick={() => void act(() => declineRequest(r.id, userId))}
                      >
                        {t('social.decline')}
                      </button>
                    </span>
                  </div>
                )
              })
            )}
          </div>

          <div className="card">
            <h2>{t('social.outgoingRequests')}</h2>
            {outgoing.length === 0 ? (
              <p className="muted">{t('social.noOutgoingRequests')}</p>
            ) : (
              outgoing.map((r) => {
                const p = profiles.get(r.following_id)
                return (
                  <div key={r.id} className="person-row">
                    <button
                      type="button"
                      className="person-info"
                      onClick={() => onOpenProfile(r.following_id)}
                    >
                      <span className="person-name">
                        {p?.display_name ?? t('social.unknownUser')}
                        {(p?.is_creator || p?.is_verified) && <span className="verified-check">✓</span>}
                      </span>
                      {p?.username && (
                        <span className="person-handle">@{p.username}</span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="link-btn lb-danger"
                      onClick={() => void act(() => unfollowUser(userId, r.following_id))}
                    >
                      {t('social.cancelRequest')}
                    </button>
                  </div>
                )
              })
            )}
          </div>
        </>
      )}
    </div>
  )
}
