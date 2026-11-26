/**
 * js/auth/shared.js — hằng/hàm cấp module dùng chung cho các phần của Auth.
 */
import { Storage } from '../storage.js?v=20261126_313';

export const AUTH_STORAGE_KEY = 'tinhoc_user';

// Danh mục chuẩn các trường và danh sách lớp theo khối (Đọc động thời gian thực từ Storage / Cloud)
export const getSchoolsData = () => Storage.getSchoolsData();

export const SCHOOLS_DATA = new Proxy({}, {
  get(target, prop) {
    if (prop === Symbol.iterator) return undefined;
    const data = Storage.getSchoolsData();
    return data[prop];
  },
  has(target, prop) {
    const data = Storage.getSchoolsData();
    return prop in data;
  },
  ownKeys() {
    return Reflect.ownKeys(Storage.getSchoolsData());
  },
  getOwnPropertyDescriptor(target, prop) {
    const data = Storage.getSchoolsData();
    if (prop in data) {
      return { configurable: true, enumerable: true, value: data[prop] };
    }
    return undefined;
  }
});
