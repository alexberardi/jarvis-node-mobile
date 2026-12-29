import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { Button, Dialog, Text } from 'react-native-paper';

import {
  cancelAccount,
  confirmAccount,
  getPendingAccount,
  startAccountSignIn,
  type Account,
  type PendingAccount,
} from '../api/accountsApi';
import { settingErrorMessage } from '../api/householdSettingsApi';

/** The confirm id jarvisd's callback puts on jarvis://auth-complete; null when the sign-in failed. */
const confirmId = (url: string): string | null => {
  const m = /[?&]confirm=([^&#]+)/.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
};

/** A finished sign-in waiting for this member to link it, with the household it was started in. */
type Pending = PendingAccount & { hh: string; confirm: string };

/**
 * The shared sign-in (jarvis-server docs/SIMPLE-SETUP.md S6, N1), used by Accounts and Connect.
 * Signing in opens the provider in the browser; jarvisd's callback stores nothing and ends on
 * jarvis://auth-complete?confirm=<id>, which closes it. The member then links the sign-in in
 * `linkDialog` (asking is the login-CSRF protection, so it is never confirmed unasked). Put
 * `linkDialog` inside a Portal.
 */
export function useAccountSignIn(hh: string, setError: (msg: string) => void, reload: () => Promise<unknown>) {
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [linking, setLinking] = useState(false);
  /** The provider just linked, for Accounts to offer the add-ons that use it; null once dismissed. */
  const [offer, setOffer] = useState<string | null>(null);

  /** pkg 'email' (Connect Gmail on an add-on's page) also asks the Gmail permissions the Email add-on uses. */
  const signIn = async (a: Pick<Account, 'provider' | 'label'>, pkg?: 'email') => {
    setSigningIn(a.provider);
    setError('');
    let res: WebBrowser.WebBrowserAuthSessionResult;
    try {
      const url = await (pkg ? startAccountSignIn(hh, a.provider, pkg) : startAccountSignIn(hh, a.provider));
      res = await WebBrowser.openAuthSessionAsync(url, 'jarvis://auth-complete');
    } catch (err) {
      setError(settingErrorMessage(err, `Couldn't start the ${a.label} sign-in.`));
      setSigningIn(null);
      await reload();
      return;
    }
    // cancel/dismiss: the member closed the browser, nothing to say.
    if (res.type === 'success') {
      const confirm = confirmId(res.url);
      if (!confirm) {
        setError(`The ${a.label} sign-in didn't finish. Try again.`);
      } else {
        try {
          setPending({ ...(await getPendingAccount(hh, confirm)), hh, confirm });
        } catch (err) {
          setError(settingErrorMessage(err, `Couldn't finish the ${a.label} sign-in.`));
        }
      }
    }
    setSigningIn(null);
    await reload();
  };

  const link = async (yes: boolean) => {
    const p = pending;
    if (!p || linking) return;
    setLinking(true);
    setError('');
    try {
      await (yes ? confirmAccount(p.hh, p.confirm) : cancelAccount(p.hh, p.confirm));
      if (yes) setOffer(p.provider);
    } catch (err) {
      setError(settingErrorMessage(err, yes ? "Couldn't link the sign-in." : "Couldn't cancel the sign-in."));
    } finally {
      setLinking(false);
      setPending(null);
      await reload();
    }
  };

  const linkDialog = (
    <Dialog visible={!!pending} onDismiss={() => void link(false)} dismissable={!linking} testID="account-link-dialog">
      <Dialog.Title>
        Link {pending?.email || `this ${pending?.label} account`} to {pending?.user} in {pending?.household}?
      </Dialog.Title>
      <Dialog.Content>
        <Text variant="bodyMedium">Only link it if you just signed in yourself. Add-ons then use this sign-in for you.</Text>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={() => void link(false)} disabled={linking} testID="account-link-cancel">Cancel</Button>
        <Button mode="contained" onPress={() => void link(true)} loading={linking} disabled={linking} testID="account-link-confirm">
          Link
        </Button>
      </Dialog.Actions>
    </Dialog>
  );

  return { signIn, signingIn, linkDialog, offer, setOffer };
}
