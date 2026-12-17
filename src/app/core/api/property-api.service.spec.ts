import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { BackendApiService } from './backend-api.service';
import { PropertyApiService } from './property-api.service';

describe('PropertyApiService image mapping', () => {
  it('preserves image sort order and does not duplicate the main image', done => {
    TestBed.configureTestingModule({
      providers: [
        PropertyApiService,
        {
          provide: BackendApiService,
          useValue: {
            get: () => of({
              id: 'property-1',
              title: 'Flat',
              city: 'Berlin',
              mainImageUrl: '/main.jpg',
              images: [
                { url: '/main.jpg', isMain: true, sortOrder: 2 },
                { url: '/first.jpg', sortOrder: 1 }
              ]
            })
          }
        }
      ]
    });

    TestBed.inject(PropertyApiService).getProperty('property-1').subscribe(property => {
      expect(property.images?.map(image => image.url)).toEqual(['/first.jpg', '/main.jpg']);
      expect(property.images?.filter(image => image.url === '/main.jpg').length).toBe(1);
      done();
    });
  });

  describe('watermarked photos from the API', () => {
    const signed = (w: number, id = 'a/b', sig = 'My1MBfjq') =>
      `https://res.cloudinary.com/demo/image/authenticated/s--${sig}--/t_wm_v1_w${w}/f_auto,q_auto/v1766000000/${id}.jpg`;
    const set = (id: string) => `${signed(480, id)} 480w, ${signed(800, id)} 800w`;

    it('lists the main photo once even though the card size and the page size are different URLs, and keeps the sizes', done => {
      TestBed.configureTestingModule({
        providers: [
          PropertyApiService,
          {
            provide: BackendApiService,
            useValue: {
              get: () => of({
                id: 'property-2', title: 'Flat', city: 'Berlin',
                mainImageUrl: signed(800, 'a/one'),
                mainImageSrcSet: set('a/one'),
                imageUrls: [signed(1280, 'a/one'), signed(1280, 'a/two')],
                imageSrcSets: [set('a/one'), set('a/two')]
              })
            }
          }
        ]
      });

      TestBed.inject(PropertyApiService).getProperty('property-2').subscribe(property => {
        expect(property.images?.length).toBe(2);
        expect(property.images?.[0].srcSet).toBe(set('a/one'));
        expect(property.images?.[1].url).toBe(signed(1280, 'a/two'));
        expect(property.images?.[1].srcSet).toBe(set('a/two'));
        done();
      });
    });
  });
});
