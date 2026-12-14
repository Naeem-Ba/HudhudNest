import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BrandLogoComponent } from './brand-logo.component';

describe('BrandLogoComponent', () => {
  let fixture: ComponentFixture<BrandLogoComponent>;
  const root = () => fixture.nativeElement as HTMLElement;
  const imgs = () => Array.from(root().querySelectorAll('img'));

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [BrandLogoComponent] });
    fixture = TestBed.createComponent(BrandLogoComponent);
    fixture.detectChanges();
  });

  it('draws the two real logo files (light and dark lettering), never a placeholder', () => {
    expect(imgs().map(i => i.getAttribute('src'))).toEqual(['/images/horizontal-logo-480.webp', '/images/horizontal-logo-dark-480.webp']);
  });

  it('names the brand once for assistive technology: the visible logo has the name, the other copy is hidden', () => {
    const [light, dark] = imgs();
    expect(light.getAttribute('alt')).toBe('HudhudNest');
    expect(dark.getAttribute('alt')).toBe('');
    expect(dark.getAttribute('aria-hidden')).toBe('true');
  });

  it('reserves the box from the file size (width/height attributes), so nothing jumps when the file arrives', () => {
    const [light, dark] = imgs();
    expect([light.getAttribute('width'), light.getAttribute('height')]).toEqual(['480', '151']);
    expect([dark.getAttribute('width'), dark.getAttribute('height')]).toEqual(['480', '153']);
  });

  it('sizes the box by width and keeps the ratio: height follows, object-fit contain, never fill', () => {
    const host = root();
    document.body.appendChild(host);
    try {
      const cs = getComputedStyle(imgs()[0]);
      expect(cs.height).not.toBe('auto'); // laid out
      expect(cs.objectFit).toBe('contain');
      expect(cs.aspectRatio.replace(/\s/g, '')).toBe('480/152');
      const r = imgs()[0].getBoundingClientRect();
      expect(r.width).toBeGreaterThan(0);
      expect(Math.abs(r.width / r.height - 480 / 152)).toBeLessThan(0.05);
    } finally {
      host.remove();
    }
  });

  it('a narrow parent shrinks the logo without distorting it', () => {
    const host = root();
    const wrap = document.createElement('div');
    wrap.style.width = '90px';
    wrap.appendChild(host);
    document.body.appendChild(wrap);
    try {
      const r = imgs()[0].getBoundingClientRect();
      expect(r.width).toBeLessThanOrEqual(90.5);
      expect(Math.abs(r.width / r.height - 480 / 152)).toBeLessThan(0.05);
    } finally {
      wrap.remove();
    }
  });

  it('loads eagerly in the header and lazily where the footer asks for it', () => {
    expect(imgs()[0].getAttribute('loading')).toBe('eager');
    fixture.componentRef.setInput('loading', 'lazy');
    fixture.detectChanges();
    expect(imgs()[0].getAttribute('loading')).toBe('lazy');
    expect(imgs()[1].getAttribute('loading')).toBe('lazy');
  });
});
