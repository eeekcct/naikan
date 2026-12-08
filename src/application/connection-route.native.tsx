import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { DeviceFlowPanel } from '../connection/screen';
import { AccessNotice, Action, Intro, Notice, Screen } from '../ui/primitives';
import { useUi } from '../ui/provider';

export function ConnectionRoute() {
  const { native } = useUi();
  const controller = native?.application.controller;
  useFocusEffect(useCallback(() => controller?.attach(), [controller]));
  const state = native?.state ?? 'disabled';
  const retry = () => { void native?.application.retry(); };
  const logout = () => { void native?.application.logout(); };
  const ready = state === 'authorized' || state === 'empty';

  return <Screen title="接続設定">
    {state === 'disconnected' && controller ? <DeviceFlowPanel controller={controller} manageAttachment={false} /> : <>
      <Intro label="アクセス" title="GitHub への接続" detail="閲覧できるのは、アプリと利用者の両方に許可されたリポジトリだけです。" />
      {ready ? <Notice title={state === 'empty' ? '認可済み・閲覧対象なし' : '閲覧できるリポジトリを確認しました'}
        detail={state === 'empty' ? 'アプリと利用者の両方に許可されたリポジトリがありません。' : undefined}>
        <Action label="閲覧権限を再確認" variant="pill" onPress={retry} />
      </Notice> : <AccessNotice access={state === 'disconnected' ? 'locked' : state} settings={false} retry={retry} />}
      {(ready || state === 'locked' || state === 'failed') && <Action label="端末の接続を解除" variant="pill" onPress={logout} />}
    </>}
  </Screen>;
}