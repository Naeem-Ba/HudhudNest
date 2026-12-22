import { TestBed } from '@angular/core/testing';
import { StructuredDataService } from './structured-data.service';

describe('StructuredDataService', () => {
  let service: StructuredDataService;
  const testId = 'ld-test-tag';

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(StructuredDataService);
  });

  afterEach(() => {
    document.getElementById(testId)?.remove();
    document.querySelectorAll('script[data-snapshot]').forEach(node => node.remove());
  });

  function addSnapshotTag(data: object): HTMLScriptElement {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute('data-snapshot', '1');
    script.textContent = JSON.stringify(data);
    document.head.appendChild(script);
    return script;
  }

  it('creates a <script type="application/ld+json"> tag with the given id', () => {
    service.setJsonLd(testId, { '@type': 'Thing', name: 'a' });

    const script = document.getElementById(testId) as HTMLScriptElement;
    expect(script).not.toBeNull();
    expect(script.type).toBe('application/ld+json');
    expect(JSON.parse(script.textContent ?? '')).toEqual({ '@type': 'Thing', name: 'a' });
  });

  it('updates the existing tag in place on a second call with the same id, never duplicating it', () => {
    service.setJsonLd(testId, { '@type': 'Thing', name: 'a' });
    service.setJsonLd(testId, { '@type': 'Thing', name: 'b' });

    expect(document.querySelectorAll(`#${testId}`).length).toBe(1);
    const script = document.getElementById(testId) as HTMLScriptElement;
    expect(JSON.parse(script.textContent ?? '')).toEqual({ '@type': 'Thing', name: 'b' });
  });

  it('removeJsonLd removes the tag, and is a no-op when nothing was ever set', () => {
    service.setJsonLd(testId, { '@type': 'Thing' });
    service.removeJsonLd(testId);
    expect(document.getElementById(testId)).toBeNull();

    expect(() => service.removeJsonLd('ld-never-set')).not.toThrow();
  });

  it('replaces the edge snapshot tag of the same @type instead of adding a second entity (SEO S-04)', () => {
    const listing = addSnapshotTag({ '@type': 'RealEstateListing', name: 'from the server' });
    const crumbs = addSnapshotTag({ '@type': 'BreadcrumbList' });

    service.setJsonLd(testId, { '@type': 'RealEstateListing', name: 'from the page' });

    expect(listing.isConnected).toBe(false);
    expect(crumbs.isConnected).toBe(true);
    const entities = Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
      .map(node => JSON.parse(node.textContent ?? '') as { '@type'?: string; name?: string })
      .filter(entry => entry['@type'] === 'RealEstateListing');
    expect(entities.length).toBe(1);
    expect(entities[0].name).toBe('from the page');
  });

  it('leaves a snapshot tag that is not valid JSON alone, and drops every snapshot tag when a page is left', () => {
    const broken = document.createElement('script');
    broken.type = 'application/ld+json';
    broken.setAttribute('data-snapshot', '1');
    broken.textContent = '{not json';
    document.head.appendChild(broken);
    const crumbs = addSnapshotTag({ '@type': 'BreadcrumbList' });

    service.setJsonLd(testId, { '@type': 'RealEstateListing' });
    expect(broken.isConnected).toBe(true);
    expect(crumbs.isConnected).toBe(true);

    service.removeJsonLd(testId);
    expect(broken.isConnected).toBe(false);
    expect(crumbs.isConnected).toBe(false);
  });

  it('buildBreadcrumbList emits a valid BreadcrumbList', () => {
    const list = service.buildBreadcrumbList([
      { name: 'الرئيسية', url: 'https://hudhudnest.com/' },
      { name: 'العقارات', url: 'https://hudhudnest.com/properties' }
    ]) as {
      '@context': string;
      '@type': string;
      itemListElement: { '@type': string; position: number; name: string; item: string }[];
    };

    expect(list['@context']).toBe('https://schema.org');
    expect(list['@type']).toBe('BreadcrumbList');
    expect(list.itemListElement.length).toBe(2);
    expect(list.itemListElement[0]).toEqual({
      '@type': 'ListItem',
      position: 1,
      name: 'الرئيسية',
      item: 'https://hudhudnest.com/'
    });
    expect(list.itemListElement[1].position).toBe(2);
  });
});
