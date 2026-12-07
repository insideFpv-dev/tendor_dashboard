'use client';

import { DocList } from './Documents';
import { CorrectStep, canCorrectStep, fieldLabel, showValue } from './CorrectStep';
import { Margin } from './Margin';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, inr, STAGE_MODULE, STAGES, type Tender } from '@/lib/types';

/**
 * Read-only view of one finished step: what was entered, nothing to change.
 * Each step shows only to roles with that step's module View; the server also
 * leaves out data the role can't see.
 */
export function StepSummary({ tender: t, step, onChanged }: { tender: Tender; step: number; onChanged?: () => void }) {
  const { can, user } = useAuth();
  const logs = (t.stepLogs ?? []).filter((l) => l.step === step);
  const allowed = step === 0 || can(`${STAGE_MODULE[step]}.view`); // step 1: everyone sees bid no / item / qty

  return (
    <div className="card done-step">
      <div className="row" style={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div className="eyebrow">Step {step + 1} of {STAGES.length} · Completed · Read only</div>
          <h2 style={{ marginTop: 4 }}>{STAGES[step]}</h2>
        </div>
      </div>
      {!allowed ? (
        <p style={{ color: 'var(--muted)', margin: 0 }}>Your role can’t view this step.</p>
      ) : (
        <Body t={t} step={step} />
      )}
      {user?.role === 'Admin' && canCorrectStep(step) && onChanged && (
        <div style={{ marginTop: 16 }}>
          <CorrectStep key={`${t.id}-${step}-${logs.length}`} tender={t} step={step} onDone={onChanged} />
        </div>
      )}
      {logs.length > 0 && (
        <div className="corrections">
          <div className="eyebrow-sm">Corrections ({logs.length})</div>
          <ul className="list">
            {logs.map((l) => (
              <li key={l.id}>
                <div className="grow">
                  <b>{fieldLabel(l.field ?? '')}: {showValue(l.field ?? '', l.oldValue)} → {showValue(l.field ?? '', l.newValue)}</b>
                  <span>{l.byUser.name} · {fmtDateTime(l.at)}{l.reason ? ` · “${l.reason}”` : ''}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Body({ t, step }: { t: Tender; step: number }) {
  const { can } = useAuth();
  const docs = (type: string) => t.documents.filter((d) => d.type === type);

  switch (step) {
    case 0: {
      const full = can('bid_upload.view');
      return (
        <>
          <Facts rows={[
            ['Bid No', <span className="mono" key="b">{t.bidNo}</span>],
            ['Item category', t.itemCategory],
            ['Quantity', t.quantity],
            ...(full ? [
              ['Bid release date', fmtDate(t.bidReleaseDate)],
              ['Bid end date', fmtDateTime(t.bidEndDate)],
              ['EMD amount', inr(t.emdAmount)],
              ['ePBG', t.epbgPercent ? `${Number(t.epbgPercent)}% for ${t.epbgDuration ?? '—'} months` : '—'],
              ['Pre-bid', fmtDateTime(t.prebidDateTime)],
              ['Pre-bid venue', t.prebidVenue],
              ['Customer', t.customerName],
              ['Address', t.customerAddress],
            ] as Row[] : []),
          ]} />
          <Docs t={t} list={[...docs('BID_DOCUMENT'), ...docs('TECH_SPEC'), ...docs('OTHER')]} />
        </>
      );
    }
    case 1:
      return t.techDecisions.length === 0 ? <Empty /> : (
        <ul className="tl">
          {t.techDecisions.map((d, i) => (
            <li key={i}>
              <b>{({ YES: 'Yes', NO: 'No', ON_HOLD: 'On hold' } as Record<string, string>)[d.decision] ?? d.decision}</b>
              {d.reason && <div style={{ marginTop: 4 }}>{d.reason}</div>}
              <span>{d.decidedBy.name}, {fmtDateTime(d.createdAt)}{d.reviewOn ? ` · review on ${fmtDate(d.reviewOn)}` : ''}</span>
            </li>
          ))}
        </ul>
      );
    case 2:
      return (
        <>
          <Facts rows={[
            ['2IC', join(t.secondInChargeName, t.secondInChargePhone)],
            ['CO', join(t.coName, t.coPhone)],
            ['Attending the pre-bid?', t.prebidAttending == null ? '—' : t.prebidAttending ? 'Yes' : 'No'],
            t.prebidAttending
              ? ['Who attends', [...t.prebidAttendees.map((a) => a.user.name), ...(t.prebidOtherAttendees ?? [])].join(', ') || '—']
              : ['Why not', t.prebidSkipReason],
          ]} />
          <Docs t={t} title="Bid documents" list={docs('BID_SUBMISSION')} />
        </>
      );
    case 3:
      return (
        <Facts rows={[
          ['Quoted price', <span key="q">{inr(t.quotedPrice)}<Margin price={t.quotedPrice} cost={t.costPrice} /></span>],
          ['TEC date and time', fmtDateTime(t.tecDateTime)],
          ['TEC venue', t.tecVenue],
        ]} />
      );
    case 4: {
      const margin = t.quotedPrice && t.costPrice ? Number(t.quotedPrice) - Number(t.costPrice) : null;
      return (
        <>
          <Facts rows={[
            ['Cost price', inr(t.costPrice)],
            ['Quoted price', inr(t.quotedPrice)],
            ['Margin', margin == null ? '—' : (
              <span key="m" className={margin < 0 ? 'down' : 'up'}>
                {inr(margin)} ({((margin / Number(t.quotedPrice)) * 100).toFixed(1)}%)
              </span>
            )],
          ]} />
          {t.bomItems.length > 0 && (
            <div className="tw" style={{ marginTop: 14 }}>
              <table>
                <thead><tr><th>Item description</th><th>Manufacturer / Brand</th><th className="num">Quantity</th></tr></thead>
                <tbody>
                  {t.bomItems.map((b, i) => (
                    <tr key={i}><td className="t">{b.description}</td><td>{b.make ?? '—'}</td><td className="num">{b.quantity}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      );
    }
    case 5:
      return (
        <Facts rows={[
          ['Project manager', t.projectManager?.name],
          ['TEC attendees from Tech', [...t.tecAttendees.filter((a) => a.side === 'TECH').map((a) => a.user.name), ...(t.tecOtherTech ?? [])].join(', ') || '—'],
        ]} />
      );
    case 6:
      return (
        <>
          <Facts rows={[
            ['TEC date and time', fmtDateTime(t.tecDateTime)],
            ['TEC venue', t.tecVenue],
            ['TEC attendees from Tech', [...t.tecAttendees.filter((a) => a.side === 'TECH').map((a) => a.user.name), ...(t.tecOtherTech ?? [])].join(', ') || '—'],
            ['TEC attendees from Sales', [...t.tecAttendees.filter((a) => a.side === 'SALES').map((a) => a.user.name), ...(t.tecOtherSales ?? [])].join(', ') || '—'],
          ]} />
          <Docs t={t} title="TEC documents" list={docs('TEC_DOCUMENT')} />
        </>
      );
    case 7:
      return (
        <Facts rows={[
          ['Was Inside FPV technically qualified?', t.qualified == null ? '—' : t.qualified ? 'Qualified' : 'Not qualified'],
          ...(t.qualified === false ? [['Reason for disqualification', t.disqualifyReason] as Row] : []),
          ['Competitors who attended the TEC', t.bidResults.filter((b) => !b.isOurCompany && b.attendedTec)
            .map((b) => `${b.bidderName} (${b.qualified ? 'qualified' : 'not qualified'})`).join(', ') || '—'],
        ]} />
      );
    case 8:
      return t.bidResults.length === 0 ? <Empty /> : (
        <div className="tw">
          <table>
            <thead><tr><th>Rank</th><th>Bidder</th><th className="num">Final price</th></tr></thead>
            <tbody>
              {t.bidResults.map((b, i) => (
                <tr key={i}>
                  <td className="t">{b.rank ? `L${b.rank}` : '—'}</td>
                  <td className={b.isOurCompany ? 't' : ''}>{b.bidderName}{b.isOurCompany && <span className="pill p-info" style={{ marginLeft: 8 }}>Us</span>}</td>
                  <td className="num">{inr(b.finalPrice)}{b.isOurCompany && <Margin price={b.finalPrice} cost={t.costPrice} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 9:
      return (
        <>
          <Facts rows={[
            ['Order date', fmtDate(t.order?.orderDate ?? null)],
            ['Duration', t.order ? `${t.order.durationMonths} months` : '—'],
            ['Delivery date', fmtDate(t.order?.deliveryDate ?? null)],
          ]} />
          <Docs t={t} title="Order document" list={docs('ORDER_DOCUMENT')} />
        </>
      );
    default:
      return <Empty />;
  }
}

type Row = [string, React.ReactNode];

function Facts({ rows }: { rows: Row[] }) {
  return (
    <dl className="facts">
      {rows.map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v ?? '—'}</dd></div>
      ))}
    </dl>
  );
}

function Docs({ t, list, title = 'Documents' }: { t: Tender; list: Tender['documents']; title?: string }) {
  if (!list.length) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <div className="eyebrow-sm">{title}</div>
      <DocList tender={t} docs={list} />
    </div>
  );
}

const Empty = () => <p style={{ color: 'var(--muted)', margin: 0 }}>Nothing recorded for this step.</p>;
const join = (name: string | null, phone: string | null) => (name ? `${name}${phone ? ` · ${phone}` : ''}` : '—');
