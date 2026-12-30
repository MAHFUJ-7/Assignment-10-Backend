import { col } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { BLOOD_GROUPS, normalizeRole } from '../../utils/constants.js';

export async function searchDonors(query = {}) {
  const bloodGroup = String(query.bloodGroup || '').trim().toUpperCase();
  const district = String(query.district || '').trim();
  const upazila = String(query.upazila || '').trim();

  if (!BLOOD_GROUPS.includes(bloodGroup)) {
    throw new ApiError(400, 'Please select a valid blood group');
  }
  if (!district) {
    throw new ApiError(400, 'Please select a district');
  }

  const filter = {
    status: 'active',
    bloodGroup,
    district,
  };
  if (upazila) filter.upazila = upazila;

  const users = await col('users')
    .find(filter, {
      projection: {
        name: 1,
        email: 1,
        image: 1,
        role: 1,
        bloodGroup: 1,
        district: 1,
        upazila: 1,
      },
    })
    .sort({ name: 1 })
    .limit(100)
    .toArray();

  return users.map((user) => ({
    id: String(user._id),
    name: user.name || 'Donor',
    email: user.email || '',
    image: user.image || '',
    bloodGroup: user.bloodGroup || '',
    district: user.district || '',
    upazila: user.upazila || '',
    role: normalizeRole(user.role),
  }));
}
