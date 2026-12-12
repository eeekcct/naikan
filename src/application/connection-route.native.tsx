import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { DeviceFlowPanel } from '../connection/screen';
import { AccessNotice, Action, Intro, Notice, Screen } from '../ui/primitives';
import { useUi } from '../ui/provider';

export function ConnectionRoute() {
  const { native } = useUi();
  const controller = native?.application.controller;
  useFocusEffect(useCallback(() => controller?.attach(), [controller]));
  const state = native?.state ?? 'disabled';
  const logoutStatus = native?.logoutStatus;
  const retry = () => { void native?.application.retry(); };
  const logout = () => { void native?.application.logout(); };
  const ready = state === 'authorized' || state === 'empty';

  if (logoutStatus === 'pending' || logoutStatus === 'incomplete') return <Screen>
    {logoutStatus === 'pending' ? <Notice title="端末のログアウトを処理中" /> :
      <Notice title="端末のログアウトは未完了です"
        detail="私有データへのアクセスは停止しています。範囲を確認できる場合だけ消去を再試行します。GitHub の設定からアプリの許可を取り消すこともできます。">
        <Action label="端末の消去を再試行" variant="pill" onPress={retry} />
      </Notice>}
  </Screen>;

  return <Screen title={ready ? '接続設定' : undefined}>
    {logoutStatus === 'complete' && <Notice title="端末のログアウトが完了しました"
      detail="この端末の対象データを消去しました。GitHub 側のアプリ許可は取り消していません。" />}
    {state === 'disconnected' && controller ? <DeviceFlowPanel controller={controller} manageAttachment={false} /> : <>
      <Intro label="アクセス" title="GitHub への接続" detail="閲覧できるのは、アプリと利用者の両方に許可されたリポジトリだけです。" />
      {ready ? <Notice title={state === 'empty' ? '認可済み・閲覧対象なし' : '閲覧できるリポジトリを確認しました'}
        detail={state === 'empty' ? 'アプリと利用者の両方に許可されたリポジトリがありません。' : undefined}>
        <Action label="ホームを開く" variant="primary" onPress={() => router.replace('/')} />
        <Action label="閲覧権限を再確認" variant="pill" onPress={retry} />
      </Notice> : <AccessNotice access={state === 'disconnected' ? 'locked' : state} settings={false} retry={retry} />}
      {native?.canLogout && <Action label="端末の接続を解除" variant="pill" onPress={logout} />}
    </>}
  </Screen>;
}