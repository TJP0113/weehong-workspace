import { Icon } from './Icon';
import { vehicleDef, vehicleImg, type VehicleDef } from '../lib/vehicles';

/** Vehicle photo shown on the vehicle card and page heroes (default: a medium box truck). */
export const TRUCK_PHOTO = vehicleImg('box-m');

/** The big picture at the top of a worksheet / inspection. Tapping it (when allowed) changes the picture. */
export function HeroVehicle({ v, onChange }: { v?: VehicleDef; onChange?: () => void }) {
  const d = v || vehicleDef('box-m')!;
  const img = <img src={vehicleImg(d.k)} alt="" width={d.w} height={d.h} />;
  return (
    <div className={`hero-photo ${d.h > d.w * 0.75 ? 'tall' : ''}`}>
      {onChange ? (
        <button type="button" className="vchange" onClick={onChange} aria-label={`车辆图片：${d.label}，更换图片`} title="更换车辆图片">
          {img}<span className="vchange-tag"><Icon name="edit" size={13} />更换图片</span>
        </button>
      ) : img}
    </div>
  );
}
export function TruckArt({ alt = '车辆照片' }: { alt?: string }) {
  return (
    <div className="hero-photo" style={{ flex: 'none', margin: '4px 0 10px', maxWidth: 'none', width: '100%' }}>
      <img src={TRUCK_PHOTO} alt={alt} width={1280} height={487} loading="lazy" />
    </div>
  );
}
