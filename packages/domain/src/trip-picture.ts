import type {Photo,Trip} from './model.js';

type Pictured=Pick<Trip,'photos'|'coverPhotoId'>;
/** The picture of a trip, on Today and in the trip list: the chosen photo while it is on the trip, otherwise the first one.
 *  v1.0.0 removes photos without knowing the choice, so it may name one that is gone. */
export const tripPicture=(trip:Pictured):Photo|undefined=>trip.photos?.find(p=>p.id===trip.coverPhotoId)??trip.photos?.[0];
/** Every removal of photos goes through here, so that none leaves the choice behind. */
export function removePhotos(trip:Pictured,gone:(photo:Photo)=>boolean){
 if(!trip.photos)return;
 trip.photos=trip.photos.filter(p=>!gone(p));
 if(!trip.photos.some(p=>p.id===trip.coverPhotoId))delete trip.coverPhotoId;
}
/** The photos of a removed stay or plan. */
export const photoOf=(placeId:string)=>(photo:Photo)=>(photo.stayId??photo.eventId)===placeId;
