import { AppError } from "../errors/app-error.js";
import { VehicleRecordRepository } from "../repositories/vehicle-record.repository.js";
export class VehicleRecordService {
  constructor(readonly repository:VehicleRecordRepository) {}
  async requireVehicle(id:number) {
    const vehicle = await this.repository.findVehicle(id);
    if(!vehicle) throw new AppError("Araç bulunamadı.",{statusCode:404,code:"VEHICLE_NOT_FOUND"});
    return vehicle;
  }
  async run<T>(action:()=>Promise<T>):Promise<T> {
    try { return await action(); }
    catch(error) {
      if(typeof error === "object" && error !== null && "code" in error) {
        if(error.code === "P2025") throw new AppError("Bu araca ait kayıt bulunamadı. Lastik işlemi için önce lastik bilgilerini kaydedin.",{statusCode:404,code:"VEHICLE_RECORD_NOT_FOUND"});
        if(error.code === "P2003") throw new AppError("İlişkili kayıt nedeniyle işlem tamamlanamadı.",{statusCode:409,code:"VEHICLE_RECORD_RELATION"});
      }
      throw error;
    }
  }
  checkDates(start:Date,end:Date) {
    if(end < start) throw new AppError("Bitiş tarihi başlangıçtan önce olamaz.",{statusCode:422,code:"INVALID_DATE_RANGE"});
  }
  checkTax(data:{isPaid?:boolean;paymentDate?:Date|null}) {
    if(Boolean(data.isPaid) !== Boolean(data.paymentDate)) throw new AppError("Ödenen vergi için ödeme tarihi girin; ödenmemiş vergiye ödeme tarihi girmeyin.",{statusCode:422,code:"INVALID_PAYMENT_DATE"});
  }
}
