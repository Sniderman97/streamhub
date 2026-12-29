import { useEffect, useState, type FormEvent } from 'react';
import { cx, useHub } from '../hub';
import { clientIdFor, signIn, useGoogleToken } from '../lib/google';
import { compact, timeAgo, useAsync } from '../lib/hooks';
import { type Comment, comments, getRating, postComment, type Rating, rate, watchPage } from '../lib/youtube';
import type { Video } from '../types';
import { Icon } from './Icon';
import { Modal } from './Modal';

/**
 * The in-app YouTube player. Uses YouTube's own embedded player, so playback is the real
 * thing. When signed in with Google, Like and Comment act on the user's actual YouTube account.
 */
export function PlayerDialog({ video, onClose }: { video: Video; onClose: () => void }) {
  const hub = useHub();
  const token = useGoogleToken();
  const apiKey = hub.settings.youtubeKey.trim();
  const canRead = !!token || !!apiKey;

  const thread = useAsync(
    () => (canRead ? comments(token ? { token } : { key: apiKey }, video.id) : Promise.resolve<Comment[]>([])),
    [video.id, token, apiKey],
  );

  const [rating, setRating] = useState<Rating>('none');
  const [mine, setMine] = useState<Comment[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRating('none');
    setMine([]);
    if (!token) return;
    let current = true;
    getRating(token, video.id).then(
      (r) => current && setRating(r),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [token, video.id]);

  const connect = async () => {
    const clientId = clientIdFor(hub.settings.googleClientId);
    if (!clientId) {
      hub.notify('Google sign-in needs a one-time setup — see Settings › YouTube.');
      hub.openSettings();
      return;
    }
    try {
      await signIn(clientId);
    } catch (err) {
      hub.notify(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const toggleLike = async () => {
    if (!token) return connect();
    const next: Rating = rating === 'like' ? 'none' : 'like';
    const previous = rating;
    setRating(next); // optimistic; rolled back if YouTube says no
    try {
      await rate(token, video.id, next);
    } catch (err) {
      setRating(previous);
      hub.notify(err instanceof Error ? err.message : "Couldn't update your like.");
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!token || !text || busy) return;
    setBusy(true);
    try {
      const posted = await postComment(token, video.id, text);
      setMine((list) => [posted, ...list]);
      setDraft('');
      hub.notify('Comment posted to YouTube.');
    } catch (err) {
      hub.notify(err instanceof Error ? err.message : "Couldn't post your comment.");
    } finally {
      setBusy(false);
    }
  };

  const all = [...mine, ...(thread.data ?? [])];
  const byline = [video.channel, timeAgo(video.published), video.views ? `${compact(video.views)} views` : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <Modal label={video.title} className="player" onClose={onClose}>
      <div className="player-frame">
        <iframe
          src={`https://www.youtube.com/embed/${video.id}?autoplay=1&rel=0&playsinline=1`}
          title={video.title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>

      <div className="player-body">
        <h2>{video.title}</h2>
        {byline && <p className="muted">{byline}</p>}

        <div className="player-actions">
          <button type="button" className={cx('btn', rating === 'like' && 'is-on')} aria-pressed={rating === 'like'} onClick={toggleLike}>
            <Icon name="like" />
            {rating === 'like' ? 'Liked' : 'Like'}
          </button>
          <a className="btn" href={watchPage(video.id)} target="_blank" rel="noopener">
            Open on YouTube
            <Icon name="external" size={16} />
          </a>
        </div>

        <section className="comments">
          <h3>Comments</h3>
          {token ? (
            <form className="comment-form" onSubmit={submit}>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Add a comment — it posts to YouTube under your account"
                rows={2}
                maxLength={5000}
              />
              <button type="submit" className="btn is-primary is-small" disabled={busy || !draft.trim()}>
                {busy ? 'Posting…' : 'Comment'}
              </button>
            </form>
          ) : (
            <button type="button" className="btn" onClick={connect}>
              Sign in with Google to like and comment
            </button>
          )}

          {!canRead ? (
            <p className="muted">Comments appear here once you're signed in.</p>
          ) : thread.loading && !thread.data ? (
            <p className="muted">Loading comments…</p>
          ) : thread.error ? (
            <p className="muted">Couldn't load comments: {thread.error.message}</p>
          ) : all.length === 0 ? (
            <p className="muted">No comments yet.</p>
          ) : (
            <ul className="comment-list">
              {all.map((c) => (
                <li key={c.id}>
                  {c.avatar ? <img src={c.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="comment-avatar" />}
                  <div>
                    <p className="comment-head">
                      <strong>{c.author}</strong>
                      <span>{timeAgo(c.published)}</span>
                    </p>
                    <p className="comment-text">{c.text}</p>
                    {c.likes > 0 && (
                      <p className="comment-likes">
                        <Icon name="like" size={13} /> {compact(c.likes)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
}
