import { Location } from '../types';
import { apiService } from './apiService';

export const locationService = {
  getLocations: (): Promise<Location[]> => apiService.get<Location[]>('/locations'),
};
