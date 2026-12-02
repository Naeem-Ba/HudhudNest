import { HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BackendApiService, RequestOptions } from './backend-api.service';
import { SKIP_ERROR_TOAST } from '../interceptors/api-error.interceptor';
import { ListingVideo } from '../models/property.model';
import { VideoUploadTicket } from '../../shared/utils/listing-video';

/** Mirrors HudhudNestApi.Application.Listings.Videos.PropertyVideoUploadSessionDto (camelCase). */
export interface ListingVideoUploadSession extends VideoUploadTicket {
  sessionId: string;
  maxBytes: number;
  maxDurationSeconds: number;
}

/**
 * The listing video endpoints. The file itself never goes through the API: the field asks for a signed ticket,
 * uploads straight to the media store, then asks the API to verify the stored file (confirm). The field shows its
 * own, translated messages, so the generic error toast is switched off for these calls.
 */
@Injectable({ providedIn: 'root' })
export class ListingVideoApiService {
  constructor(private readonly api: BackendApiService) {}

  createUploadSession(propertyId: string): Observable<ListingVideoUploadSession> {
    return this.api.post<ListingVideoUploadSession>(`/properties/${propertyId}/video/upload-session`, undefined, this.quiet());
  }

  confirm(propertyId: string, sessionId: string): Observable<ListingVideo> {
    return this.api.post<ListingVideo>(`/properties/${propertyId}/video/confirm`, { sessionId }, this.quiet());
  }

  delete(propertyId: string): Observable<void> {
    return this.api.delete<void>(`/properties/${propertyId}/video`, undefined, this.quiet());
  }

  private quiet(): RequestOptions {
    return { context: new HttpContext().set(SKIP_ERROR_TOAST, true) };
  }
}
