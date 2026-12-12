import { useEffect, useState, useSyncExternalStore } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Action, Copy, Intro, Notice, Screen, useColors } from '../ui/primitives';
import { DEVICE_VERIFICATION_URL } from '../core/githubDevice';
import type { ConnectionController, ConnectionState } from './controller';

const messages: Record<Exclude<ConnectionState['kind'], 'waiting'>, string> = {
  idle: 'GitHub 未接続',
  unconfigured: '公開 Client ID を入力してください',
  'invalid-client-id': '公開 Client ID の形式を確認してください',
  starting: '認可コードを取得しています',
  checking: '閲覧できるリポジトリを確認しています',
  authorized: '閲覧できるリポジトリを確認しました',
  empty: '認可済み・閲覧対象なし',
  locked: '閲覧権限を確認できませんでした',
  cancelled: '接続を中止しました',
  denied: 'GitHub で認可が拒否されました',
  expired: '認可コードの期限が切れました',
  failed: '接続に失敗しました',
  paused: '接続を一時停止しました',
};

export interface DeviceFlowScreenProps {
  controller: ConnectionController;
  /** Pass false when a navigation container keeps an unfocused screen mounted. */
  visible?: boolean;
  /** Set false when the owner handles attachment synchronously on route focus/blur. */
  manageAttachment?: boolean;
}

export function DeviceFlowScreen(props: DeviceFlowScreenProps) {
  return <Screen title="接続設定"><DeviceFlowPanel {...props} /></Screen>;
}

/** Embeddable in connection settings without owning navigation or session initialization. */
export function DeviceFlowPanel({ controller, visible = true, manageAttachment = true }: DeviceFlowScreenProps) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [clientId, setClientId] = useState('');
  const colors = useColors();
  useEffect(() => { if (visible && manageAttachment) return controller.attach(); }, [controller, manageAttachment, visible]);
  if (!visible) return null;

  const waiting = state.kind === 'waiting';
  const notice = waiting ? 'GitHub で認可コードを入力してください' : messages[state.kind];
  const warning = ['failed', 'denied', 'expired', 'locked', 'invalid-client-id'].includes(state.kind);
  let detail: string | undefined;
  if (state.kind === 'failed') detail = state.stage === 'session' ? '認可後の確認を完了できなかったため、資料は表示しません。' : '認可コードを確認できませんでした。時間をおいて、もう一度お試しください。';
  if (state.kind === 'empty') detail = 'アプリで選択され、利用者にも閲覧権限のあるリポジトリがありません。';
  if (state.kind === 'expired') detail = '接続を開始し、新しいコードを取得してください。';

  return <View style={{ gap: 14 }}>
    <Intro label="アクセス" title="GitHub への接続" detail="閲覧できるのは、アプリと利用者の両方に許可されたリポジトリだけです。" />
    <Notice title={notice} detail={detail} warning={warning} />
    {waiting && <View style={{ gap: 8 }}>
      <Copy>コードを長押ししてコピーできます。ブラウザで GitHub の認可を済ませたら、アプリ切り替えで Naikan に戻ってください。同じ認可を確認します。</Copy>
      <Text selectable accessibilityLabel={`認可コード ${state.userCode.split('').join(' ')}`} style={{ color: colors.ink, fontSize: 28, fontWeight: '700', letterSpacing: 2 }}>{state.userCode}</Text>
      <Copy tone="soft">有効期限まで {state.remainingSeconds} 秒</Copy>
      {state.browser === 'failed' && <Notice title="ブラウザを開けませんでした" detail={`もう一度開くか、${DEVICE_VERIFICATION_URL} をブラウザに入力してください。`} warning />}
      <Action label="GitHub をブラウザで開く" variant="primary" icon="next" onPress={() => { void controller.openVerification(); }} disabled={state.browser === 'opening'} />
    </View>}
    {(waiting || state.kind === 'starting' || state.kind === 'paused') && <Action label="接続を中止" variant="pill" icon="close" onPress={controller.cancel} />}
    {state.canStart && <View style={{ gap: 8 }}>
      <Copy>GitHub App の公開 Client ID</Copy>
      <TextInput accessibilityLabel="GitHub App の公開 Client ID" value={clientId} onChangeText={setClientId} autoComplete="off" importantForAutofill="no" autoCapitalize="none" autoCorrect={false} spellCheck={false}
        style={{ color: colors.ink, backgroundColor: colors.panel, borderColor: colors.line, borderWidth: 1, borderRadius: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 }} />
      <Copy tone="soft">Client Secret、トークン、秘密鍵は入力しないでください。</Copy>
      <Action label="GitHub に接続" variant="primary" onPress={() => { setClientId(''); void controller.start(clientId); }} />
    </View>}
  </View>;
}
