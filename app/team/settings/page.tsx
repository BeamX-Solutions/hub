import { AdminTabs } from '@/components/AdminTabs';
import { countOpenErrors } from '@/lib/errors';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { adminPage } from '@/lib/auth';
import { getSettings, type Settings } from '@/lib/settings';
import { saveSettingsAction } from '../invoices/actions';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  await adminPage();
  const s = await getSettings();
  const input = (key: keyof Settings, label: string, hint?: string) => (
    <div className="field">
      <label htmlFor={key}>{label}</label>
      <input id={key} name={key} defaultValue={s[key]} />
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
  const area = (key: keyof Settings, label: string, rows = 3) => (
    <div className="field"><label htmlFor={key}>{label}</label><textarea id={key} name={key} rows={rows} defaultValue={s[key]} /></div>
  );
  return (
    <div className="narrow-form">
      <PageHead title="Admin" sub="What is printed on invoices, and optional features. Admins only." />
      <AdminTabs openErrors={await countOpenErrors()} />
      <ActionForm action={saveSettingsAction} reset={false} className="form">
        <div className="card">
          <div className="card__head"><h2>Business details</h2></div>
          <div className="card__body form">
            {input('company_name', 'Business name')}
            {area('company_address', 'Address (one line per row)', 2)}
            <div className="fields3">{input('company_phone', 'Phone')}{input('company_email', 'Email')}{input('company_website', 'Website')}</div>
          </div>
        </div>
        <div className="card">
          <div className="card__head"><h2>Bank details</h2></div>
          <div className="card__body"><div className="fields3">{input('bank_name', 'Bank')}{input('bank_account_number', 'Account number')}{input('bank_account_name', 'Account name')}</div></div>
        </div>
        <div className="card">
          <div className="card__head"><h2>Invoices</h2></div>
          <div className="card__body form">
            <div className="fields3">
              {input('invoice_prefix', 'Number prefix', 'e.g. INV-')}
              {input('invoice_next', 'Next number', 'Your last Zoho invoice was INV-116.')}
              {input('invoice_terms', 'Default terms', 'e.g. Due on Receipt')}
            </div>
            {area('invoice_notes', 'Default notes', 3)}
            {area('invoice_conditions', 'Default terms and conditions', 3)}
          </div>
        </div>
        <div className="card">
          <div className="card__head"><h2>Features</h2></div>
          <div className="card__body stack">
            <input type="hidden" name="has_time_tracking" value="1" />
            <label className="check"><input type="checkbox" name="time_tracking" defaultChecked={s.time_tracking === 'on'} /> Time tracking</label>
            <p className="small muted" style={{ margin: 0 }}>
              Log hours on tasks with a timer, see weekly totals and a report by client. Off by default, since BeamX bills fixed prices.
              Turning it off hides it everywhere; anything already logged is kept.
            </p>
          </div>
        </div>
        <div><SubmitButton pending="Saving…">Save settings</SubmitButton></div>
      </ActionForm>
    </div>
  );
}
