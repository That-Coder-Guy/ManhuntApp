import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
    IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonFooter, IonInput, IonToast, IonIcon,
    IonSegment, IonSegmentButton, IonLabel
} from '@ionic/react';
import { imageOutline, closeOutline, happyOutline, arrowUndoOutline } from 'ionicons/icons';
import { CHAT_MAX_CHARS, CHAT_REACTIONS, messageTime, reactionsOf, ownReaction, messageExcerpt, listNames } from '../utils/chat';
import { compressChatImage, formatBytes } from '../utils/chatImage';
import { chatImageUrl } from '../utils/api';
import { playerName } from '../utils/players';

/**
 * A picture in a message: a button showing it small, that opens it full
 * screen. The space it takes is known before it loads (its size comes with
 * the message), so the conversation doesn't jump as pictures arrive. A
 * picture the server no longer keeps says so instead.
 */
function ChatPicture({ lobbyId, image, from, onOpen })
{
    const [failed, setFailed] = useState(false);
    if (image.gone || failed)
    {
        return <p className="chat-image-gone" data-testid="chat-image-gone">Picture no longer kept</p>;
    }
    const src = chatImageUrl(lobbyId, image.id);
    // Sized here, from the numbers, not by the picture once it has loaded.
    // The most it is shown at: 15rem wide or the picture's own width, and no
    // taller than 18rem (--chat-image-height), in the picture's own shape
    const most = {
        '--chat-image-width': `min(15rem, ${image.width}px, calc(var(--chat-image-height) * ${image.width} / ${image.height}))`
    };
    // The wrapper is what gives the message its width (index.css): that
    // much beside words, and nothing at all in a message with only a
    // picture, which is then as narrow as its header and the picture fills it
    return (
        <div className="chat-image-fit" style={most}>
            <button
                type="button"
                className="chat-image"
                style={{ aspectRatio: `${image.width} / ${image.height}` }}
                data-testid="chat-image"
                aria-label={`Open the picture from ${from}`}
                onClick={() => onOpen({ src, from, width: image.width, height: image.height })}
            >
                <img src={src} width={image.width} height={image.height} alt="" loading="lazy" onError={() => setFailed(true)} />
            </button>
        </div>
    );
}

// What each chat is called, and who reads it
const SIDES = {
    seekers: { name: 'Seekers', them: 'the seekers', only: 'Only the seekers see what’s written here.' },
    hiders: { name: 'Hiders', them: 'the hiders', only: 'Only the hiders see what’s written here.' }
};

/**
 * The lobby's chats: one conversation everyone in the lobby shares, seekers
 * and hiders alike, and one for this player's own side that the other side
 * never gets. A switch at the top goes between them (`tab`: 'all' or
 * 'side'), with a count on the one not showing. Before a game there are no
 * sides (`side` is null: the seekers are picked when it starts), so there is
 * only everyone's chat and no switch. Newest at the bottom, with the box to write in under it. A message
 * is words, a picture, or both; a picture is compressed on this phone before
 * it's sent (utils/chatImage.js) and opens full screen when tapped.
 *
 * Tapping a message (or the face beside it) opens a row under it: six emoji
 * to react with, and Reply. A reaction shows on the message as a chip with
 * how many gave it; each player has one per message, and tapping a chip
 * gives or takes back that one. Reply puts the message above the box until
 * the answer is sent; the answer then carries a quote of it, which leads
 * back to the message when tapped.
 */
function ChatModal({ isOpen, onClose, lobbyId, tab = 'all', onTab, side, messages, unreadElsewhere = 0, players, selfId, showRoles = false, sendChat, reactChat })
{
    const own = SIDES[side] ?? SIDES.hiders;
    const onSide = tab === 'side';
    const contentRef = useRef(null);
    const fileRef = useRef(null);
    const inputRef = useRef(null);
    const listRef = useRef(null);
    const actionsRef = useRef(null);
    // The message whose row of reactions and Reply is open (its id), the one
    // being answered, and the one just jumped to from a quote
    const [openId, setOpenId] = useState(null);
    const [replyId, setReplyId] = useState(null);
    const [flashId, setFlashId] = useState(null);
    const [text, setText] = useState('');
    const [isSending, setIsSending] = useState(false);
    const [error, setError] = useState('');
    // The picture chosen for the next message: { blob, type, width, height, url }
    const [picture, setPicture] = useState(null);
    const [isPreparing, setIsPreparing] = useState(false);
    // The picture open full screen: { src, from, width, height }
    const [viewing, setViewing] = useState(null);

    // Keep the newest message in view: on opening, and as each one arrives
    const lastId = messages.length ? messages[messages.length - 1].id : 0;
    useEffect(() =>
    {
        if (isOpen) contentRef.current?.scrollToBottom(200);
    }, [isOpen, lastId]);
    // The other chat: straight to its end. An answer belongs to the chat its
    // message is in, so one being written doesn't cross over
    useEffect(() =>
    {
        contentRef.current?.scrollToBottom(0);
        setOpenId(null);
        setReplyId(null);
    }, [tab]);
    // On changing sides, what was being written is dropped: words meant for
    // the hiders must not be one tap from the seekers' chat
    useEffect(() =>
    {
        setText('');
        setPicture(null);
        setOpenId(null);
        setReplyId(null);
    }, [side]);

    const byId = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages]);
    // (a message that has gone from this phone's list can't be answered)
    const replying = replyId === null ? null : byId.get(replyId) ?? null;

    // Their name now, if they're still here; else the one the message was sent under
    const senderOf = (message) => players.find((p) => p.player_id === message.player_id);
    function nameOf(message)
    {
        if (message.player_id === selfId) return 'You';
        const sender = senderOf(message);
        return sender ? playerName(sender) : message.name || 'A player who left';
    }
    // Who gave a reaction, this player first
    function reactorNames(playerIds)
    {
        const others = playerIds.filter((id) => id !== selfId).map((id) =>
        {
            const player = players.find((p) => p.player_id === id);
            return player ? playerName(player) : 'someone who left';
        });
        return playerIds.includes(selfId) ? ['You', ...others] : others;
    }

    // The open row is under its message, which may be the last: bring it into view
    useEffect(() =>
    {
        if (openId !== null) actionsRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [openId]);
    // A first reaction makes its message a row taller. Reading the end of
    // the conversation, stay at the end
    const reactedCount = messages.filter((message) => message.reactions).length;
    useEffect(() =>
    {
        const content = contentRef.current;
        if (!isOpen || !content) return;
        content.getScrollElement().then((el) =>
        {
            const fromEnd = el.scrollHeight - el.clientHeight - el.scrollTop;
            if (fromEnd > 0 && fromEnd < 96) content.scrollToBottom(200);
        });
    }, [isOpen, reactedCount]);
    // The message a quote led to is lit for a moment
    useEffect(() =>
    {
        if (flashId === null) return undefined;
        const timer = setTimeout(() => setFlashId(null), 1600);
        return () => clearTimeout(timer);
    }, [flashId]);

    // A tap on a message opens its row, or closes it; a tap anywhere else in
    // the conversation closes whichever is open. (Buttons do their own work:
    // a picture opens, a chip reacts.)
    function tapConversation(event)
    {
        const target = event.target;
        if (!(target instanceof Element) || target.closest('button, .chat-actions')) return;
        const item = target.closest('[data-message-id]');
        const id = item ? Number(item.dataset.messageId) : null;
        setOpenId((current) => (id !== null && id !== current ? id : null));
    }

    // Give this emoji to a message, or take it back if it's already this
    // player's. The server sends everyone the message's reactions afresh
    async function react(message, emoji)
    {
        setOpenId(null);
        try {
            await reactChat(message.id, ownReaction(message, selfId) === emoji ? null : emoji);
        } catch (err) {
            setError(err.status === 'network_error'
                ? "Couldn't reach the server. Check your connection and try again."
                : err.message || 'That reaction didn’t go through. Try again.');
        }
    }

    function startReply(message)
    {
        setReplyId(message.id);
        setOpenId(null);
        inputRef.current?.setFocus();
    }

    // From a quote to the message it quotes
    function showMessage(id)
    {
        const item = listRef.current?.querySelector(`[data-message-id="${id}"]`);
        if (!item) return;
        item.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setFlashId(id);
    }

    const count = (number) => (
        <span className="chat-tab-count" data-testid="chat-tab-unread" aria-label={`${number} new`}>{number > 9 ? '9+' : number}</span>
    );

    // The preview's address holds the picture in memory until it's let go
    const pictureUrl = picture?.url;
    useEffect(() => () => { if (pictureUrl) URL.revokeObjectURL(pictureUrl); }, [pictureUrl]);

    async function choosePicture(event)
    {
        const file = event.target.files?.[0];
        // So choosing the same file again still counts as a change
        event.target.value = '';
        if (!file || isPreparing) return;
        setIsPreparing(true);
        try {
            const prepared = await compressChatImage(file);
            setPicture({ ...prepared, url: URL.createObjectURL(prepared.blob) });
        } catch (err) {
            setError(err.message || "That picture couldn't be used. Try another one.");
        } finally {
            setIsPreparing(false);
        }
    }

    async function send()
    {
        const message = text.trim();
        if ((!message && !picture) || isSending) return;
        setIsSending(true);
        try {
            const image = picture
                ? { data: await picture.blob.arrayBuffer(), width: picture.width, height: picture.height }
                : null;
            await sendChat(message, image, replying?.id ?? null);
            setText('');
            setPicture(null);
            setReplyId(null);
        } catch (err) {
            setError(err.status === 'network_error'
                ? "Couldn't reach the server. Check your connection and try again."
                : err.message || 'That didn’t send. Try again.');
        } finally {
            setIsSending(false);
        }
    }

    return (
        <IonModal
            isOpen={isOpen}
            onDidPresent={() => contentRef.current?.scrollToBottom(0)}
            onDidDismiss={onClose}
            className="chat-modal"
            data-testid="chat-modal"
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Chat</IonTitle>
                    <IonButtons slot="end">
                        <IonButton data-testid="chat-close" onClick={onClose}>Close</IonButton>
                    </IonButtons>
                </IonToolbar>
                {side && <div className="chat-tabs">
                    <IonSegment
                        className={`role-segment chat-tab-switch${onSide ? ' chat-tab-switch--side' : ''}`}
                        value={tab}
                        onIonChange={(e) => onTab(e.detail.value)}
                        aria-label="Chat with"
                        data-testid="chat-tabs"
                        data-side={side}
                    >
                        <IonSegmentButton value="all" data-testid="chat-tab-all">
                            <IonLabel>Everyone{onSide && unreadElsewhere > 0 && count(unreadElsewhere)}</IonLabel>
                        </IonSegmentButton>
                        <IonSegmentButton value="side" data-testid="chat-tab-side">
                            <IonLabel>{own.name}{!onSide && unreadElsewhere > 0 && count(unreadElsewhere)}</IonLabel>
                        </IonSegmentButton>
                    </IonSegment>
                </div>}
            </IonHeader>

            <IonContent ref={contentRef} className="ion-padding chat-content" onClick={tapConversation}>
                {messages.length === 0 ? (
                    <p className="chat-empty" data-testid="chat-empty">
                        No messages yet. {onSide ? own.only : 'Everyone in the lobby sees what’s written here.'}
                    </p>
                ) : (
                    <ol className="chat-list" data-testid="chat-list" ref={listRef}>
                        {messages.map((message) =>
                        {
                            const mine = message.player_id === selfId;
                            const sender = senderOf(message);
                            const name = nameOf(message);
                            const reactions = reactionsOf(message, selfId);
                            const given = ownReaction(message, selfId);
                            const open = openId === message.id;
                            // The message this one answers. It may not be on this
                            // phone: too old to be kept, or said to a side before
                            // this player came onto it
                            const answers = message.reply_to === undefined || message.reply_to === null ? null : byId.get(message.reply_to) ?? false;
                            return (
                                <Fragment key={message.id}>
                                    <li
                                        // A picture and no words: only as wide as its header needs
                                        className={`chat-message${mine ? ' chat-message--mine' : ''}${message.image && !message.text ? ' chat-message--picture' : ''}${flashId === message.id ? ' chat-message--flash' : ''}`}
                                        data-testid="chat-message"
                                        data-message-id={message.id}
                                    >
                                        <div className="chat-meta">
                                            <span className="chat-name">{name}</span>
                                            {showRoles && sender && <span className="chat-role">{sender.is_seeker ? 'Seeker' : 'Hider'}</span>}
                                            <span className="chat-time">{messageTime(message.at)}</span>
                                        </div>
                                        {answers && (
                                            <button
                                                type="button"
                                                className="chat-quote"
                                                data-testid="chat-quote"
                                                aria-label={`In reply to ${nameOf(answers)}: ${messageExcerpt(answers)}. Show that message`}
                                                onClick={() => showMessage(answers.id)}
                                            >
                                                <span className="chat-quote-name">{nameOf(answers)}</span>
                                                <span className="chat-quote-text">{messageExcerpt(answers)}</span>
                                            </button>
                                        )}
                                        {answers === false && (
                                            <p className="chat-quote chat-quote--gone" data-testid="chat-quote">In reply to an earlier message</p>
                                        )}
                                        {message.image && (
                                            <ChatPicture lobbyId={lobbyId} image={message.image} from={mine ? 'you' : name} onOpen={setViewing} />
                                        )}
                                        {message.text && <p className="chat-text">{message.text}</p>}
                                        {reactions.length > 0 && (
                                            <div className="chat-reactions" data-testid="chat-reactions">
                                                {reactions.map((one) => (
                                                    <button
                                                        key={one.emoji}
                                                        type="button"
                                                        className={`chat-reaction${one.mine ? ' chat-reaction--mine' : ''}`}
                                                        data-testid="chat-reaction"
                                                        data-emoji={one.emoji}
                                                        aria-pressed={one.mine}
                                                        aria-label={`${one.emoji} from ${listNames(reactorNames(one.players))}. ${one.mine ? 'Take yours back' : 'Give it too'}`}
                                                        onClick={() => react(message, one.emoji)}
                                                    >
                                                        <span className="chat-reaction-emoji" aria-hidden="true">{one.emoji}</span>
                                                        <span className="chat-reaction-count">{one.players.length}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            className="chat-more"
                                            data-testid="chat-more"
                                            aria-label={`React or reply to ${mine ? 'your' : `${name}’s`} message`}
                                            aria-expanded={open}
                                            onClick={() => setOpenId(open ? null : message.id)}
                                        >
                                            <IonIcon icon={happyOutline} aria-hidden="true" />
                                        </button>
                                    </li>
                                    {open && (
                                        <li className={`chat-actions${mine ? ' chat-actions--mine' : ''}`} data-testid="chat-actions" ref={actionsRef}>
                                            <div className="chat-actions-row" role="group" aria-label="React or reply">
                                                {CHAT_REACTIONS.map((emoji) => (
                                                    <button
                                                        key={emoji}
                                                        type="button"
                                                        className={`chat-react${given === emoji ? ' chat-react--on' : ''}`}
                                                        data-testid="chat-react"
                                                        data-emoji={emoji}
                                                        aria-pressed={given === emoji}
                                                        aria-label={given === emoji ? `Take back your ${emoji}` : `React with ${emoji}`}
                                                        onClick={() => react(message, emoji)}
                                                    >
                                                        {emoji}
                                                    </button>
                                                ))}
                                                <button type="button" className="chat-reply" data-testid="chat-reply" onClick={() => startReply(message)}>
                                                    <IonIcon icon={arrowUndoOutline} aria-hidden="true" />
                                                    Reply
                                                </button>
                                            </div>
                                            {reactions.length > 0 && (
                                                <p className="chat-reactors" data-testid="chat-reactors">
                                                    {reactions.map((one) => (
                                                        <span key={one.emoji}>{one.emoji} {listNames(reactorNames(one.players))}</span>
                                                    ))}
                                                </p>
                                            )}
                                        </li>
                                    )}
                                </Fragment>
                            );
                        })}
                    </ol>
                )}
            </IonContent>

            <IonFooter className="chat-footer">
                {replying && (
                    <div className="chat-replying" data-testid="chat-replying">
                        <IonIcon className="chat-replying-icon" icon={arrowUndoOutline} aria-hidden="true" />
                        <div className="chat-replying-what">
                            <span className="chat-replying-to">Replying to {replying.player_id === selfId ? 'yourself' : nameOf(replying)}</span>
                            <span className="chat-replying-text">{messageExcerpt(replying)}</span>
                        </div>
                        <button type="button" className="chat-attachment-remove" data-testid="chat-replying-cancel" aria-label="Stop replying" onClick={() => setReplyId(null)}>
                            <IonIcon icon={closeOutline} aria-hidden="true" />
                        </button>
                    </div>
                )}
                {picture && (
                    <div className="chat-attachment" data-testid="chat-attachment">
                        <img src={picture.url} alt="The picture you’re about to send" />
                        <span className="chat-attachment-note">Picture · {formatBytes(picture.blob.size)}</span>
                        <button type="button" className="chat-attachment-remove" data-testid="chat-attachment-remove" aria-label="Remove the picture" onClick={() => setPicture(null)}>
                            <IonIcon icon={closeOutline} aria-hidden="true" />
                        </button>
                    </div>
                )}
                <div className="chat-form">
                    <input ref={fileRef} type="file" accept="image/*" hidden data-testid="chat-file" onChange={choosePicture} />
                    <button
                        type="button"
                        className="chat-attach"
                        data-testid="chat-attach"
                        aria-label={picture ? 'Choose a different picture' : 'Add a picture'}
                        disabled={isPreparing || isSending}
                        onClick={() => fileRef.current?.click()}
                    >
                        <IonIcon icon={imageOutline} aria-hidden="true" />
                    </button>
                    <IonInput
                        ref={inputRef}
                        className="chat-input"
                        data-testid="chat-input"
                        aria-label="Message"
                        placeholder={picture ? 'Add a few words' : replying ? 'Write your reply' : onSide ? `Message ${own.them}` : 'Message everyone'}
                        value={text}
                        maxlength={CHAT_MAX_CHARS}
                        enterkeyhint="send"
                        autocapitalize="sentences"
                        onIonInput={(e) => setText(e.detail.value ?? '')}
                        onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
                    />
                    <IonButton data-testid="chat-send" disabled={(!text.trim() && !picture) || isSending || isPreparing} onClick={send}>
                        Send
                    </IonButton>
                </div>
            </IonFooter>

            {/* A picture, full screen: tap it, or Close, to go back */}
            <IonModal
                isOpen={!!viewing}
                onDidDismiss={() => setViewing(null)}
                className="chat-viewer"
                data-testid="chat-viewer"
            >
                <div className="chat-viewer-stage" onClick={() => setViewing(null)}>
                    {viewing && (
                        <img
                            src={viewing.src}
                            width={viewing.width}
                            height={viewing.height}
                            alt={`Picture from ${viewing.from}`}
                            data-testid="chat-viewer-image"
                        />
                    )}
                    <button type="button" className="chat-viewer-close" data-testid="chat-viewer-close" onClick={() => setViewing(null)}>
                        Close
                    </button>
                </div>
            </IonModal>

            <IonToast isOpen={!!error} message={error} duration={4000} onDidDismiss={() => setError('')} />
        </IonModal>
    );
}

export default ChatModal;
