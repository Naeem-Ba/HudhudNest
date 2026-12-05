import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * شارة «مكتب مؤسس»: ذهبية هادئة بأيقونة وسام، تُعرض بجانب اسم المكتب. تعريف بدور المكتب في مرحلة التأسيس فقط،
 * وليست تقييم جودة ولا ضمانًا قانونيًا (النص المساعد يقول ذلك). النص مترجم ويعمل في RTL وLTR بخصائص منطقية.
 * `compact` يُخفي النص ويُبقي الأيقونة (للبطاقات الضيقة) مع label مقروء للقارئ الشاشي.
 */
@Component({
  selector: 'app-founding-office-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslateModule],
  template: `
    <span class="founding-badge" [class.founding-badge--compact]="compact" data-testid="founding-badge"
          [attr.title]="'FOUNDING.HINT' | translate" role="note">
      <svg class="founding-badge__icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
        <path fill="currentColor" d="M12 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm0 2.2 1.3 2.7 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4L12 4.2z"/>
        <path fill="currentColor" d="M8 14.9 6.5 22l5.5-2.7 5.5 2.7L16 14.9a7.9 7.9 0 0 1-8 0z"/>
      </svg>
      <span class="founding-badge__text" [class.sr-only]="compact">{{ 'FOUNDING.BADGE' | translate }}</span>
    </span>
  `,
  styles: [`
    :host { display: inline-flex; align-self: flex-start; }
    .founding-badge {
      display: inline-flex; align-items: center; gap: .3rem; padding: .15rem .6rem; border-radius: 999px;
      background: var(--gold-soft); color: var(--gold-text); border: 1px solid var(--gold);
      font-size: .78rem; font-weight: 700; line-height: 1.3; white-space: nowrap;
    }
    .founding-badge--compact { padding: .15rem .35rem; }
    .founding-badge__icon { flex: none; }
    .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); border: 0; white-space: nowrap; }
  `]
})
export class FoundingOfficeBadgeComponent {
  @Input() compact = false;
}
