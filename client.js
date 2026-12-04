/**
 * Client half of the API-key balance strip.
 *
 * Registers one ambient entry in `conversation.composer.dock`, the row below
 * the composer card, and renders the money available to this installation.
 * The strip opens a small panel with the wallet breakdown, what this process
 * has spent, and the Platform actions; the figures come from the package's own
 * Host half over one exact local route, so the browser never sees the key.
 */
window.__ModuleLoader__.load({
  id: 'dsh-wallet-strip',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NAMESPACE = 'api-balance-strip';
    const ENDPOINT = '/plugin-api/api-balance';
    const REFRESH_MS = 60000;
    /** Below this amount in any funded wallet the strip warns. */
    const LOW_BALANCE = 5;

    const DICTS = {
      en: {
        'api-key': 'API key',
        account: 'DeepSeek account',
        loading: 'Checking balance…',
        unavailable: 'Balance unavailable',
        retry: 'Retry',
        'not-configured': 'No API key',
        'invalid-key': 'API key rejected',
        'account-failed': 'Balance unavailable',
        refresh: 'Refresh balance',
        'low-balance': 'Not enough balance',
        'low short': 'low',
        'topped-up': 'topped up',
        bonus: 'bonus',
        spent: 'Spent since start',
        'spend-today': 'Today',
        'spend-week': 'last 7 days',
        'history-hint': 'Daily history collects from now on.',
        tariff: 'Tariff',
        'now-peak': 'Peak now',
        'now-off': 'Off-peak now',
        until: 'until',
        'tariff-note': 'USD per 1M · cache hit / miss / output · CN holidays are off-peak',
        peak: 'peak',
        offpeak: 'off-peak',
        forecast: 'Lasts about',
        days: 'days',
        updated: 'Updated',
        close: 'Close',
        topup: 'Top up',
        wallet: 'Wallet',
      },
      ru: {
        'api-key': 'API-ключ',
        account: 'Аккаунт DeepSeek',
        loading: 'Проверяем баланс…',
        unavailable: 'Баланс недоступен',
        retry: 'Повторить',
        'not-configured': 'Нет API-ключа',
        'invalid-key': 'Ключ отклонён',
        'account-failed': 'Баланс недоступен',
        refresh: 'Обновить баланс',
        'low-balance': 'Недостаточно средств',
        'low short': 'мало',
        'topped-up': 'пополнено',
        bonus: 'бонус',
        spent: 'Потрачено с запуска',
        'spend-today': 'Сегодня',
        'spend-week': 'за 7 дней',
        'history-hint': 'История копится с этого момента.',
        tariff: 'Тариф',
        'now-peak': 'Сейчас пик',
        'now-off': 'Сейчас офф-пик',
        until: 'до',
        'tariff-note': 'USD за 1M · кэш-хит / промах / выход · праздники КНР — офф-пик',
        peak: 'пик',
        offpeak: 'офф-пик',
        forecast: 'Хватит примерно на',
        days: 'дн.',
        updated: 'Обновлено',
        close: 'Закрыть',
        topup: 'Пополнить',
        wallet: 'Кошелёк',
      },
    };

    const CURRENCY_SYMBOL = { CNY: '¥', USD: '$' };

    function fallbackTranslate(key) {
      const value = DICTS.en[key];
      return value === undefined ? key : value;
    }

    function moneyText(currency, amount) {
      if (amount === undefined || amount === null) return '';
      const text = String(amount);
      if (!text) return '';
      const symbol = CURRENCY_SYMBOL[currency];
      return symbol ? symbol + text : text + ' ' + currency;
    }

    function priceText(currency, value) {
      const number = Number(value);
      const text = !Number.isFinite(number)
        ? String(value)
        : number < 0.01
          ? number.toFixed(4)
          : number < 1
            ? number.toFixed(3)
            : number.toFixed(2);
      return moneyText(currency, text);
    }

    function timeText(timestamp) {
      if (!timestamp) return '';
      const date = new Date(timestamp);
      if (Number.isNaN(date.getTime())) return '';
      return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    }

    /**
     * The switch time with the date, but only when it is not today.
     * An off-peak stretch can run for days (Friday evening to Monday morning),
     * and a bare "until 04:00" then keeps looking like a frozen clock.
     */
    function untilText(timestamp) {
      const time = timeText(timestamp);
      if (!time) return '';
      const target = new Date(timestamp);
      const now = new Date();
      const sameDay =
        target.getFullYear() === now.getFullYear() &&
        target.getMonth() === now.getMonth() &&
        target.getDate() === now.getDate();
      if (sameDay) return time;
      const day = String(target.getDate()).padStart(2, '0');
      const month = String(target.getMonth() + 1).padStart(2, '0');
      return time + ', ' + day + '.' + month;
    }

    const CSS = [
      '.dsh-balance-wrap{position:relative;display:flex;justify-content:center;width:100%;}',
      '.dsh-balance{display:flex;align-items:center;justify-content:center;gap:8px;',
      'width:100%;margin:0;padding:2px 12px;background:transparent;border:0;border-radius:6px;',
      'font:inherit;font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary);',
      'cursor:pointer;-webkit-user-select:none;user-select:none;}',
      '.dsh-balance:hover{color:var(--dsw-alias-label-primary);}',
      '.dsh-balance:focus-visible,.dsh-balance-pop button:focus-visible,.dsh-balance-pop a:focus-visible',
      '{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.dsh-balance__dot{flex:none;width:6px;height:6px;border-radius:50%;',
      'background:var(--dsw-alias-state-idle-primary);}',
      ".dsh-balance__dot[data-tone='ok']{background:var(--dsw-alias-state-success-primary);}",
      ".dsh-balance__dot[data-tone='warn']{background:var(--dsw-alias-state-warn-primary);}",
      ".dsh-balance__dot[data-tone='error']{background:var(--dsw-alias-state-error-primary);}",
      '.dsh-balance__amount{color:var(--dsw-alias-label-primary);font-weight:500;',
      'font-variant-numeric:tabular-nums;}',
      '.dsh-balance__flag{color:var(--dsw-alias-state-warn-primary);font-weight:500;}',
      '.dsh-balance-pop{position:absolute;z-index:30;right:8px;bottom:calc(100% + 10px);',
      'width:296px;max-width:calc(100vw - 32px);padding:12px 14px;border-radius:12px;',
      'border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);',
      'color:var(--dsw-alias-label-primary);font-size:12.5px;line-height:1.45;text-align:left;',
      'animation:dsh-balance-pop-in .14s ease-out;}',
      '.dsh-balance-pop__head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;',
      'margin-bottom:8px;}',
      '.dsh-balance-pop__title{font-weight:600;}',
      '.dsh-balance-pop__time{color:var(--dsw-alias-label-secondary);font-size:11.5px;}',
      '.dsh-balance-pop__wallet{display:flex;align-items:baseline;justify-content:space-between;gap:8px;',
      'padding:3px 0;}',
      '.dsh-balance-pop__wallet-name{color:var(--dsw-alias-label-secondary);}',
      '.dsh-balance-pop__wallet-amount{font-variant-numeric:tabular-nums;font-weight:500;}',
      '.dsh-balance-pop__note{color:var(--dsw-alias-label-secondary);font-size:11.5px;margin-top:4px;}',
      '.dsh-balance-hist{display:flex;flex-direction:column;gap:6px;margin-top:10px;}',
      '.dsh-balance-hist__bars{display:flex;align-items:flex-end;gap:3px;height:34px;}',
      '.dsh-balance-hist__col{flex:1;display:flex;align-items:flex-end;justify-content:center;height:100%;}',
      '.dsh-balance-hist__bar{width:100%;max-width:20px;min-height:2px;border-radius:3px 3px 0 0;',
      'background:var(--dsw-alias-border-l2);}',
      '.dsh-balance-hist__bar[data-today="true"]{background:var(--dsw-alias-brand-primary);}',
      '.dsh-balance-hist__bar[data-topup="true"]{background:var(--dsw-alias-state-success-primary);}',
      '.dsh-balance-tariff{margin-top:10px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1);',
      'display:flex;flex-direction:column;gap:6px;}',
      '.dsh-balance-tariff__head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;',
      'font-size:11.5px;font-weight:600;}',
      '.dsh-balance-tariff__state{font-weight:500;color:var(--dsw-alias-state-warn-primary);}',
      '.dsh-balance-tariff__state[data-peak="false"]{color:var(--dsw-alias-state-success-primary);}',
      '.dsh-balance-tariff__days{display:flex;gap:3px;}',
      '.dsh-balance-tariff__day{flex:1;display:flex;flex-direction:column;align-items:center;gap:1px;',
      'padding:3px 0;border-radius:5px;background:var(--dsw-alias-bg-layer-2);font-size:10.5px;',
      'color:var(--dsw-alias-label-secondary);}',
      '.dsh-balance-tariff__day[data-peak="true"]{color:var(--dsw-alias-label-primary);}',
      '.dsh-balance-tariff__price{display:flex;justify-content:space-between;gap:8px;font-size:11px;',
      'font-variant-numeric:tabular-nums;}',
      '.dsh-balance-tariff__model{color:var(--dsw-alias-label-secondary);}',
      '.dsh-balance-pop__rule{height:1px;margin:10px 0;background:var(--dsw-alias-border-l1);}',
      '.dsh-balance-pop__actions{display:flex;align-items:center;gap:8px;justify-content:flex-end;}',
      '.dsh-balance-pop__action{appearance:none;border:1px solid var(--dsw-alias-border-l2);',
      'background:transparent;color:var(--dsw-alias-label-primary);border-radius:8px;',
      'font:inherit;font-size:12px;line-height:1;padding:7px 10px;cursor:pointer;text-decoration:none;}',
      '.dsh-balance-pop__action:hover{background:var(--dsw-alias-bg-layer-2);}',
      '.dsh-balance-pop__action[data-variant="primary"]{border-color:transparent;',
      'background:var(--dsw-alias-brand-primary);color:#fff;}',
      '@keyframes dsh-balance-pop-in{from{opacity:0;transform:translateY(4px)}',
      'to{opacity:1;transform:translateY(0)}}',
      '@media (prefers-reduced-motion:reduce){.dsh-balance-pop{animation:none}}',
      '.dsh-balance-set{display:flex;flex-direction:column;gap:14px;max-width:520px;',
      'color:var(--dsw-alias-label-primary);}',
      '.dsh-balance-set__intro{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.5;}',
      '.dsh-balance-set__field{display:flex;flex-direction:column;gap:6px;font-size:12.5px;}',
      '.dsh-balance-set__field > span{color:var(--dsw-alias-label-secondary);}',
      '.dsh-balance-set__input{box-sizing:border-box;width:160px;padding:8px 10px;',
      'border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);',
      'color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;}',
      '.dsh-balance-set__input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);',
      'outline-offset:1px;border-color:transparent;}',
      '.dsh-balance-set__actions{display:flex;align-items:center;gap:10px;}',
      '.dsh-balance-set__save{appearance:none;border:0;border-radius:8px;padding:8px 14px;',
      'background:var(--dsw-alias-brand-primary);color:#fff;font:inherit;font-size:12.5px;cursor:pointer;}',
      '.dsh-balance-set__save:disabled{opacity:.55;cursor:default;}',
      '.dsh-balance-set__status{color:var(--dsw-alias-label-secondary);font-size:12px;}',
      '.dsh-balance-set__status[data-error="true"]{color:var(--dsw-alias-state-error-primary);}',
      '.dsh-balance-set__note{margin:0;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.5;}',
    ].join('');

    function createStrip(locale, i18n) {
      function useTranslate() {
        const [, force] = React.useState(0);
        React.useEffect(() => {
          if (!locale || typeof locale.subscribe !== 'function') return undefined;
          return locale.subscribe(() => force((revision) => revision + 1));
        }, []);
        return i18n.t;
      }

      return function ApiBalanceStrip() {
        const t = useTranslate();
        const [state, setState] = React.useState({ status: 'loading' });
        const [open, setOpen] = React.useState(false);
        const [busy, setBusy] = React.useState(false);
        const wrapRef = React.useRef(null);
        const aliveRef = React.useRef(true);
        const busyRef = React.useRef(false);

        const load = React.useCallback(async (manual) => {
          if (manual) {
            busyRef.current = true;
            setBusy(true);
          }
          try {
            const response = await fetch(ENDPOINT, {
              headers: { accept: 'application/json' },
              cache: 'no-store',
            });
            const data = await response.json();
            if (!aliveRef.current) return;
            if (data && data.ok) setState({ status: 'ready', data });
            else setState({ status: 'error', code: (data && data.code) || 'unavailable' });
          } catch {
            if (aliveRef.current) setState({ status: 'error', code: 'network' });
          } finally {
            if (manual) {
              busyRef.current = false;
              if (aliveRef.current) setBusy(false);
            }
          }
        }, []);

        React.useEffect(() => {
          aliveRef.current = true;
          load(false);
          const timer = window.setInterval(() => {
            if (!busyRef.current) load(false);
          }, REFRESH_MS);
          const onVisibility = () => {
            if (document.visibilityState === 'visible') load(false);
          };
          document.addEventListener('visibilitychange', onVisibility);
          return () => {
            aliveRef.current = false;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibility);
          };
        }, [load]);

        React.useEffect(() => {
          if (!open) return undefined;
          const onKey = (event) => {
            if (event.key === 'Escape') setOpen(false);
          };
          const onPointerDown = (event) => {
            const wrap = wrapRef.current;
            if (wrap && !wrap.contains(event.target)) setOpen(false);
          };
          document.addEventListener('keydown', onKey);
          document.addEventListener('pointerdown', onPointerDown, true);
          return () => {
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('pointerdown', onPointerDown, true);
          };
        }, [open]);

        const ready = state.status === 'ready';
        const data = ready ? state.data : undefined;
        const allWallets = data && Array.isArray(data.wallets) ? data.wallets : [];
        const funded = allWallets.filter((wallet) => Number(wallet.total) > 0);
        const shown = funded.length > 0 ? funded : allWallets;
        const threshold =
          data && Number.isFinite(Number(data.threshold)) ? Number(data.threshold) : LOW_BALANCE;
        const low = ready && funded.some((wallet) => Number(wallet.total) < threshold);
        const spent = data && Array.isArray(data.spent) ? data.spent : [];
        const links = data && data.links ? data.links : undefined;

        let tone = 'idle';
        let label;
        let amount = '';
        let title = t('refresh');
        let showLow = false;

        if (state.status === 'loading') {
          label = t('loading');
        } else if (state.status === 'error') {
          const code = state.code;
          if (code === 'not-configured') {
            label = t('not-configured');
          } else if (code === 'invalid-key') {
            label = t('invalid-key');
            tone = 'error';
          } else if (code === 'account-failed') {
            label = t('account-failed');
            tone = 'error';
          } else {
            label = t('unavailable');
            tone = 'error';
          }
          if (tone === 'error') {
            label = label + ' · ' + t('retry');
            title = t('unavailable');
          }
        } else {
          label = data.source === 'account' ? t('account') : t('api-key');
          amount = shown.map((wallet) => moneyText(wallet.currency, wallet.total)).filter(Boolean).join(' · ');
          if (!amount) {
            label = t('unavailable');
            tone = 'error';
          } else if (data.available === false || funded.length === 0) {
            tone = 'warn';
            title = t('low-balance');
          } else if (low) {
            tone = 'warn';
            showLow = true;
            title = t('low-balance');
          } else {
            tone = 'ok';
          }
        }

        const walletRows = allWallets.map((wallet, index) => {
          const extras = [];
          if (wallet.granted !== undefined && Number(wallet.granted) > 0) {
            extras.push(t('bonus') + ' ' + moneyText(wallet.currency, wallet.granted));
          }
          if (wallet.toppedUp !== undefined && Number(wallet.toppedUp) > 0) {
            extras.push(t('topped-up') + ' ' + moneyText(wallet.currency, wallet.toppedUp));
          }
          return h(
            'div',
            { className: 'dsh-balance-pop__wallet', key: 'w' + index },
            h('span', { className: 'dsh-balance-pop__wallet-name' }, wallet.currency),
            h(
              'span',
              { className: 'dsh-balance-pop__wallet-amount' },
              moneyText(wallet.currency, wallet.total),
              extras.length > 0
                ? h('span', { className: 'dsh-balance-pop__note' }, ' · ' + extras.join(', '))
                : null,
            ),
          );
        });

        const spentText = spent
          .map((entry) => moneyText(entry.currency, entry.amount))
          .filter(Boolean)
          .join(' · ');

        const historyDays = data && Array.isArray(data.history) ? data.history : [];
        const chartCurrency = shown.length > 0 ? shown[0].currency : allWallets[0] && allWallets[0].currency;
        const chartValues = historyDays.map((day) =>
          chartCurrency && day && day.spent ? Number(day.spent[chartCurrency]) || 0 : 0,
        );
        const chartMax = Math.max(...chartValues, 0.01);
        const todaySpent = chartValues.length > 0 ? chartValues[chartValues.length - 1] : 0;
        const weekSpent = chartValues.slice(-7).reduce((sum, value) => sum + value, 0);
        const dayLabel = (date) => {
          const parts = String(date || '').split('-');
          return parts.length === 3 ? parts[2] + '.' + parts[1] : String(date || '');
        };
        const amountText = (value) =>
          chartCurrency ? moneyText(chartCurrency, Number(value).toFixed(2)) : Number(value).toFixed(2);

        const tariff = data && data.tariff ? data.tariff : undefined;
        const weekdayNames =
          locale === 'ru'
            ? ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
            : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const hourSuffix = locale === 'ru' ? 'ч' : 'h';

        let forecastText = '';
        if (spent.length > 0 && data && data.since) {
          const daysElapsed = (Date.now() - data.since) / 86400000;
          const entry = spent[0];
          const wallet = allWallets.find((item) => item.currency === entry.currency);
          if (daysElapsed > 0.02 && wallet) {
            const rate = Number(entry.amount) / daysElapsed;
            const total = Number(wallet.total);
            if (rate > 0 && total > 0) {
              const days = total / rate;
              forecastText =
                t('forecast') + ' ~' + (days >= 10 ? Math.round(days) : days.toFixed(1)) + ' ' + t('days');
            }
          }
        }

        return h(
          'div',
          { className: 'dsh-balance-wrap', ref: wrapRef },
          h('style', { key: 'style' }, CSS),
          open && ready
            ? h(
                'div',
                {
                  key: 'pop',
                  className: 'dsh-balance-pop',
                  role: 'dialog',
                  'aria-label': data.source === 'account' ? t('account') : t('api-key'),
                },
                h(
                  'div',
                  { className: 'dsh-balance-pop__head' },
                  h(
                    'span',
                    { className: 'dsh-balance-pop__title' },
                    data.source === 'account' ? t('account') : t('api-key'),
                  ),
                  h(
                    'span',
                    { className: 'dsh-balance-pop__time' },
                    t('updated') + ' ' + timeText(data.fetchedAt),
                  ),
                ),
                walletRows,
                historyDays.length > 0
                  ? h(
                      'div',
                      { className: 'dsh-balance-hist', key: 'hist' },
                      h(
                        'div',
                        { className: 'dsh-balance-hist__bars' },
                        historyDays.map((day, index) =>
                          h(
                            'div',
                            {
                              className: 'dsh-balance-hist__col',
                              key: day.date,
                              title: dayLabel(day.date) + ' — ' + amountText(chartValues[index] || 0),
                            },
                            h('div', {
                              className: 'dsh-balance-hist__bar',
                              'data-today': index === historyDays.length - 1,
                              style: {
                                height:
                                  Math.max(2, Math.round(((chartValues[index] || 0) / chartMax) * 32)) + 'px',
                              },
                            }),
                          ),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'dsh-balance-pop__note' },
                        t('spend-today') +
                          ': ' +
                          amountText(todaySpent) +
                          ' · ' +
                          t('spend-week') +
                          ': ' +
                          amountText(weekSpent),
                      ),
                    )
                  : h('div', { className: 'dsh-balance-pop__note', key: 'hint' }, t('history-hint')),
                tariff
                  ? h(
                      'div',
                      { className: 'dsh-balance-tariff', key: 'tariff' },
                      h(
                        'div',
                        { className: 'dsh-balance-tariff__head' },
                        h('span', { key: 't' }, t('tariff')),
                        h(
                          'span',
                          {
                            key: 's',
                            className: 'dsh-balance-tariff__state',
                            'data-peak': tariff.now && tariff.now.peak ? 'true' : 'false',
                          },
                          (tariff.now && tariff.now.peak ? t('now-peak') : t('now-off')) +
                            (tariff.now && tariff.now.until
                              ? ' · ' + t('until') + ' ' + untilText(tariff.now.until)
                              : ''),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'dsh-balance-tariff__days' },
                        (tariff.days || []).map((day) =>
                          h(
                            'div',
                            {
                              className: 'dsh-balance-tariff__day',
                              key: day.date,
                              'data-peak': day.peakHours > 0 ? 'true' : 'false',
                              title: day.date,
                            },
                            h('span', { key: 'wd' }, weekdayNames[day.weekday] || ''),
                            h(
                              'span',
                              { key: 'h' },
                              day.peakHours > 0 ? day.peakHours + hourSuffix : '—',
                            ),
                          ),
                        ),
                      ),
                      (tariff.prices || []).map((entry) =>
                        h(
                          'div',
                          {
                            className: 'dsh-balance-tariff__price',
                            key: entry.model,
                            title:
                              t('offpeak') +
                              ': ' +
                              entry.offpeak
                                .map((value) => priceText(tariff.currency, value))
                                .join(' / '),
                          },
                          h(
                            'span',
                            { key: 'm', className: 'dsh-balance-tariff__model' },
                            entry.model.replace('deepseek-', ''),
                          ),
                          h(
                            'span',
                            { key: 'p' },
                            entry.peak
                              .map((value) => priceText(tariff.currency, value))
                              .join(' / '),
                          ),
                        ),
                      ),
                      h('div', { className: 'dsh-balance-pop__note', key: 'note' }, t('tariff-note')),
                    )
                  : null,
                spentText
                  ? h('div', { className: 'dsh-balance-pop__note' }, t('spent') + ': ' + spentText)
                  : null,
                forecastText
                  ? h('div', { className: 'dsh-balance-pop__note' }, forecastText)
                  : null,
                low ? h('div', { className: 'dsh-balance-pop__note' }, t('low-balance')) : null,
                h('div', { className: 'dsh-balance-pop__rule' }),
                h(
                  'div',
                  { className: 'dsh-balance-pop__actions' },
                  links && links.topUpUrl
                    ? h(
                        'a',
                        {
                          className: 'dsh-balance-pop__action',
                          href: links.topUpUrl,
                          target: '_blank',
                          rel: 'noreferrer',
                        },
                        t('topup'),
                      )
                    : null,
                  h(
                    'button',
                    {
                      className: 'dsh-balance-pop__action',
                      type: 'button',
                      onClick: () => load(true),
                      disabled: busy,
                    },
                    busy ? '…' : t('refresh'),
                  ),
                ),
              )
            : null,
          h(
            'button',
            {
              key: 'strip',
              type: 'button',
              className: 'dsh-balance',
              title,
              'aria-label': title,
              'aria-expanded': open,
              onClick: () => setOpen((value) => !value),
            },
            h('span', {
              key: 'dot',
              className: 'dsh-balance__dot',
              'data-tone': tone,
              'aria-hidden': true,
            }),
            h('span', { key: 'label', className: 'dsh-balance__label' }, label),
            amount ? h('span', { key: 'amount', className: 'dsh-balance__amount' }, amount) : null,
            showLow
              ? h('span', { key: 'low', className: 'dsh-balance__flag' }, '· ' + t('low short'))
              : null,
          ),
        );
      };
    }

    function BalanceSettingsPage() {
      const [value, setValue] = React.useState('');
      const [state, setState] = React.useState('loading');
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(false);

      const load = React.useCallback(async () => {
        try {
          const response = await fetch('/plugin-api/balance-settings', {
            headers: { accept: 'application/json' },
            cache: 'no-store',
          });
          const data = await response.json();
          if (data && data.ok) {
            setValue(String(data.threshold));
            setState('ready');
          } else {
            setState('failed');
          }
        } catch {
          setState('failed');
        }
      }, []);

      React.useEffect(() => {
        load();
      }, [load]);

      const save = async () => {
        const threshold = Number(value);
        if (!Number.isFinite(threshold) || threshold < 0) {
          setError(true);
          return;
        }
        setBusy(true);
        setError(false);
        try {
          const response = await fetch('/plugin-api/balance-settings', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ threshold }),
          });
          const data = await response.json();
          if (data && data.ok) {
            setValue(String(data.threshold));
            setState('saved');
          } else {
            setState('failed');
            setError(true);
          }
        } catch {
          setState('failed');
          setError(true);
        } finally {
          setBusy(false);
        }
      };

      const status =
        state === 'loading'
          ? 'Загрузка…'
          : state === 'saved'
            ? 'Сохранено. Полоска подхватит при следующем обновлении.'
            : state === 'failed'
              ? 'Не удалось сохранить.'
              : '';

      return h(
        'div',
        { className: 'dsh-balance-set' },
        h('style', { key: 'style' }, CSS),
        h(
          'p',
          { key: 'intro', className: 'dsh-balance-set__intro' },
          'Ниже этого значения полоска под полем ввода считает, что денег мало: точка желтеет и появляется подпись «мало». Порог проверяется для каждого кошелька отдельно — юани и доллары считаются независимо.',
        ),
        h(
          'label',
          { key: 'field', className: 'dsh-balance-set__field' },
          h('span', null, 'Порог «мало»'),
          h('input', {
            className: 'dsh-balance-set__input',
            type: 'number',
            min: 0,
            step: 0.5,
            value,
            onChange: (event) => {
              setValue(event.target.value);
              setState('ready');
            },
          }),
        ),
        h(
          'div',
          { key: 'actions', className: 'dsh-balance-set__actions' },
          h(
            'button',
            { type: 'button', className: 'dsh-balance-set__save', onClick: save, disabled: busy },
            busy ? '…' : 'Сохранить',
          ),
          h('span', { className: 'dsh-balance-set__status', 'data-error': error }, status),
        ),
        h(
          'p',
          { key: 'note', className: 'dsh-balance-set__note' },
          '0 отключает предупреждение. Значение хранится в профиле.',
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const i18n = { t: fallbackTranslate };
        const locale = ctx.get('locale');
        if (locale) {
          ctx.effect(() => {
            const disposers = [];
            for (const id of Object.keys(DICTS)) {
              try {
                disposers.push(locale.register(NAMESPACE, id, DICTS[id]));
              } catch {
                // A duplicate registration keeps the already-installed dictionary.
              }
            }
            try {
              i18n.t = locale.bind(NAMESPACE);
            } catch {
              i18n.t = fallbackTranslate;
            }
            return () => {
              i18n.t = fallbackTranslate;
              for (const dispose of disposers) {
                try {
                  dispose();
                } catch {
                  // Disposal is idempotent by contract; a late failure is harmless.
                }
              }
            };
          });
        }

        const Strip = createStrip(locale, i18n);
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            { name: 'conversation.composer.dock', id: 'api-key-balance', order: 2 },
            Strip,
          ),
        );
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            { name: 'settings.section', id: 'balance', order: 26, label: () => 'Баланс' },
            BalanceSettingsPage,
          ),
        );
      },
    };
  },
});
