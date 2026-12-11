const pool = require('../../config/db');
const bcrypt = require('bcrypt');


/* ========= COMMON USER (MANAGER / DRIVER / LIFTER) ========= */


const SALARY_ROLES = ['DRIVER', 'MANAGER', 'LIFTER'];

const USER_ROLE_FIELDS = {
  DRIVER: [
    'aadhaar_number',
    'pan_number',
    'driving_license_number',
    'bank_account_number',
    'ifsc_code',
    'bank_holder_name',
  ],
  MANAGER: [
    'aadhaar_number',
    'pan_number',
    'bank_account_number',
    'ifsc_code',
    'bank_holder_name',
  ],
  LIFTER: [
    'aadhaar_number',
    'pan_number',
    'bank_account_number',
    'ifsc_code',
    'bank_holder_name',
  ],
};

const USER_MASTER_FIELDS = [
  'aadhaar_number',
  'pan_number',
  'driving_license_number',
  'bank_account_number',
  'ifsc_code',
  'bank_holder_name',
];

const normalizeUserFields = (data, role) => {
  if (!USER_ROLE_FIELDS[role]) {
    throw new Error('Invalid user role');
  }

  const result = {};

  for (const field of USER_MASTER_FIELDS) {
    if (data[field] === undefined) continue;

    if (!USER_ROLE_FIELDS[role].includes(field)) {
      throw new Error(`${field} is not applicable for ${role}`);
    }

    const value =
      data[field] === null || data[field] === ''
        ? null
        : String(data[field]).trim();

    result[field] = value || null;
  }

  if (result.aadhaar_number) {
    result.aadhaar_number = result.aadhaar_number.replace(/\s/g, '');

    if (!/^\d{12}$/.test(result.aadhaar_number)) {
      throw new Error('Aadhaar number must contain exactly 12 digits');
    }
  }

  if (result.pan_number) {
    result.pan_number = result.pan_number.toUpperCase();

    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(result.pan_number)) {
      throw new Error('Invalid PAN number');
    }
  }

  if (result.ifsc_code) {
    result.ifsc_code = result.ifsc_code.toUpperCase();

    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(result.ifsc_code)) {
      throw new Error('Invalid IFSC code');
    }
  }

  if (result.bank_account_number) {
    if (!/^\d{6,34}$/.test(result.bank_account_number)) {
      throw new Error('Bank account number must contain 6 to 34 digits');
    }
  }

  if (result.bank_holder_name && result.bank_holder_name.length > 100) {
    throw new Error('Bank holder name cannot exceed 100 characters');
  }

  if (result.driving_license_number) {
    result.driving_license_number =
      result.driving_license_number.toUpperCase();

    if (!/^[A-Z0-9/-]{5,30}$/.test(result.driving_license_number)) {
      throw new Error('Invalid driving licence number');
    }
  }

  return result;
};

const validateSalary = (monthly_salary) => {
  if (
    monthly_salary === undefined ||
    monthly_salary === null ||
    monthly_salary === ''
  ) {
    return null;
  }

  const salary = Number(monthly_salary);

  if (
    !Number.isFinite(salary) ||
    salary < 0 ||
    Math.round(salary * 100) !== salary * 100
  ) {
    throw new Error(
      'Monthly salary must be a non-negative amount with at most 2 decimal places'
    );
  }

  return salary;
};

const validateDriverCar = async (companyId, carId) => {
  if (carId === null || carId === undefined || carId === '') {
    return null;
  }

  const result = await pool.query(
    `
    SELECT id
    FROM car_master
    WHERE id = $1
      AND company_id = $2
      AND is_active = TRUE
    `,
    [carId, companyId]
  );

  if (!result.rows.length) {
    throw new Error('Selected car not found or inactive');
  }

  return result.rows[0].id;
};


const validateDeliveryDriverCar = async (companyId, driverId) => {
  const result = await pool.query(
    `
    SELECT
      u.id AS driver_id,
      u.car_id,
      c.id AS assigned_car_id,
      c.is_active,
      c.max_capacity_cages
    FROM users u
    LEFT JOIN car_master c
      ON c.id = u.car_id
     AND c.company_id = u.company_id
    WHERE u.id = $1
      AND u.company_id = $2
      AND u.role::text = 'DRIVER'
    `,
    [driverId, companyId]
  );

  if (!result.rows.length) {
    throw new Error('Delivery driver not found for this company');
  }

  const driver = result.rows[0];

  if (
    !driver.car_id ||
    !driver.assigned_car_id ||
    driver.is_active !== true ||
    Number(driver.max_capacity_cages) <= 0
  ) {
    throw new Error(
      'This driver does not have an active vehicle assigned. Please assign an active car with valid cage capacity before creating this trip.'
    );
  }

  return driver;
};



/* ========= CREATE USER ========= */
exports.createUser = async (
  companyId,
  data,
  role
) => {
  const {
    name,
    mobile,
    password,
    monthly_salary,
  } = data;

  if (!name || !mobile || !password) {
    throw new Error('Name, mobile and password are required');
  }

  if (!USER_ROLE_FIELDS[role]) {
    throw new Error('Invalid user role');
  }

  const salary = SALARY_ROLES.includes(role)
    ? validateSalary(monthly_salary)
    : null;

  const masterFields = normalizeUserFields(data, role);

  if (role !== 'DRIVER' && data.car_id != null && data.car_id !== '') {
  throw new Error('Car assignment is allowed only for drivers');
}

const carId =
  role === 'DRIVER'
    ? await validateDriverCar(companyId, data.car_id)
    : null;

  const exists = await pool.query(
    'SELECT id FROM users WHERE mobile = $1',
    [mobile]
  );

  if (exists.rows.length) {
    throw new Error('Mobile already exists');
  }

  const hash = await bcrypt.hash(password, 10);

const res = await pool.query(
  `
  INSERT INTO users (
    company_id,
    name,
    mobile,
    password,
    role,
    monthly_salary,
    aadhaar_number,
    pan_number,
    driving_license_number,
    bank_account_number,
    ifsc_code,
    bank_holder_name,
    car_id
  )
  VALUES (
    $1, $2, $3, $4, $5, $6,
    $7, $8, $9, $10, $11, $12, $13
  )
  RETURNING
    id,
    name,
    mobile,
    role,
    monthly_salary,
    aadhaar_number,
    pan_number,
    driving_license_number,
    bank_account_number,
    ifsc_code,
    bank_holder_name,
    car_id
  `,
  [
    companyId,
    name.trim(),
    mobile,
    hash,
    role,
    salary,
    masterFields.aadhaar_number ?? null,
    masterFields.pan_number ?? null,
    masterFields.driving_license_number ?? null,
    masterFields.bank_account_number ?? null,
    masterFields.ifsc_code ?? null,
    masterFields.bank_holder_name ?? null,
    carId,
  ]
);

  return {
    message: `${role} created`,
    user: res.rows[0],
  };
};

/* ========= GET USERS ========= */
exports.getUsers = async (companyId, role) => {
  if (!USER_ROLE_FIELDS[role]) {
    throw new Error('Invalid user role');
  }

  const res = await pool.query(
    `
    SELECT
      u.id,
      u.name,
      u.mobile,
      u.status,
      u.created_at,
      u.monthly_salary,
      u.aadhaar_number,
      u.pan_number,
      u.driving_license_number,
      u.bank_account_number,
      u.ifsc_code,
      u.bank_holder_name,
      u.car_id,
      c.car_number,
      c.model_name AS car_model_name,
      c.max_capacity_cages
    FROM users u
    LEFT JOIN car_master c
      ON c.id = u.car_id
      AND c.company_id = u.company_id
    WHERE u.company_id = $1
      AND u.role = $2
    ORDER BY u.created_at DESC
    `,
    [companyId, role]
  );

  return res.rows;
};

/* ========= UPDATE USER ========= */

exports.updateUser = async (companyId, userId, data, role) => {
  if (!USER_ROLE_FIELDS[role]) {
    throw new Error('Invalid user role');
  }

  const {
    name,
    mobile,
    monthly_salary,
  } = data;

  const hasName = name !== undefined;
  const hasMobile = mobile !== undefined;
  const hasSalary = monthly_salary !== undefined;

  // Detect whether car_id was included in the request.
  // null or empty string means unassign the car.
  const hasCarId = Object.prototype.hasOwnProperty.call(data, 'car_id');

  const masterFields = normalizeUserFields(data, role);
  const hasMasterFields = Object.keys(masterFields).length > 0;

  if (
    !hasName &&
    !hasMobile &&
    !hasSalary &&
    !hasMasterFields &&
    !hasCarId
  ) {
    throw new Error('Nothing to update');
  }

  if (hasName && (!name || !String(name).trim())) {
    throw new Error('Name cannot be empty');
  }

  if (hasMobile && (!mobile || !String(mobile).trim())) {
    throw new Error('Mobile cannot be empty');
  }

  if (hasSalary && !SALARY_ROLES.includes(role)) {
    throw new Error(`Salary updates are not allowed for ${role}`);
  }

  // Car assignment is allowed only for drivers.
  if (
    hasCarId &&
    role !== 'DRIVER' &&
    data.car_id != null &&
    data.car_id !== ''
  ) {
    throw new Error('Car assignment is allowed only for drivers');
  }

  const carId = hasCarId && role === 'DRIVER'
    ? await validateDriverCar(companyId, data.car_id)
    : undefined;

  const salary = hasSalary
    ? validateSalary(monthly_salary)
    : undefined;

  if (hasMobile) {
    const exists = await pool.query(
      `
      SELECT id
      FROM users
      WHERE mobile = $1
        AND id <> $2
      `,
      [mobile, userId]
    );

    if (exists.rows.length) {
      throw new Error('Mobile already exists');
    }
  }

  const updateFields = [];
  const values = [];
  let paramIndex = 1;

  const addField = (column, value) => {
    updateFields.push(`${column} = $${paramIndex++}`);
    values.push(value);
  };

  if (hasName) {
    addField('name', String(name).trim());
  }

  if (hasMobile) {
    addField('mobile', String(mobile).trim());
  }

  if (hasSalary) {
    addField('monthly_salary', salary);
  }

  if (hasCarId && role === 'DRIVER') {
    addField('car_id', carId);
  }

  // Only fixed, role-approved database columns are updated.
  for (const field of USER_ROLE_FIELDS[role]) {
    if (masterFields[field] !== undefined) {
      addField(field, masterFields[field]);
    }
  }

  values.push(userId, companyId, role);

  const res = await pool.query(
    `
    UPDATE users
    SET ${updateFields.join(', ')}
    WHERE id = $${paramIndex++}
      AND company_id = $${paramIndex++}
      AND role = $${paramIndex}
    RETURNING
      id,
      name,
      mobile,
      role,
      monthly_salary,
      aadhaar_number,
      pan_number,
      driving_license_number,
      bank_account_number,
      ifsc_code,
      bank_holder_name,
      car_id
    `,
    values
  );

  if (!res.rows.length) {
    throw new Error(`${role} not found`);
  }

  return {
    message: `${role} updated successfully`,
    user: res.rows[0],
  };
};


/* ========= DELETE USER ========= */
exports.deleteUser = async (companyId, userId, role) => {
  const res = await pool.query(
    `
    DELETE FROM users
    WHERE id = $1
      AND company_id = $2
      AND role = $3
    RETURNING id
    `,
    [userId, companyId, role]
  );

  if (!res.rows.length) {
    throw new Error(`${role} not found`);
  }

  return {
    message: `${role} deleted successfully`,
  };
};



/* ========= CARS ========= */

// CREATE CAR
exports.createCar = async (
  companyId,
  data = {},
  rcBookFile = null
) => {
  const {
    car_number,
    model_name,
    max_capacity_cages,
  } = data;

  if (!car_number || !model_name || !max_capacity_cages) {
    throw new Error('All fields required');
  }

  // Check duplicate car number
  const exists = await pool.query(
    `
    SELECT id
    FROM car_master
    WHERE company_id = $1
      AND car_number = $2
    `,
    [companyId, car_number]
  );

  if (exists.rows.length) {
    throw new Error('Car number already exists');
  }

  const rcBookUrl = rcBookFile
    ? `/uploads/car-rc/${rcBookFile.filename}`
    : null;

  const result = await pool.query(
    `
    INSERT INTO car_master (
      company_id,
      car_number,
      model_name,
      max_capacity_cages,
      rc_book_url
    )
    VALUES ($1, $2, $3, $4, $5)
    RETURNING *
    `,
    [
      companyId,
      car_number,
      model_name,
      max_capacity_cages,
      rcBookUrl,
    ]
  );

  return {
    message: 'Car created successfully',
    car: result.rows[0],
  };
};


// GET ALL CARS
exports.getCars = async (companyId) => {
  const result = await pool.query(
    `
    SELECT
      id,
      car_number,
      model_name,
      max_capacity_cages,
      rc_book_url,
      is_active,
      created_at
    FROM car_master
    WHERE company_id = $1
    ORDER BY created_at DESC
    `,
    [companyId]
  );

  return result.rows;
};


// UPDATE CAR STATUS
exports.updateCarStatus = async (
  companyId,
  carId,
  is_active
) => {
  if (typeof is_active !== 'boolean') {
    throw new Error('Invalid status');
  }

  const result = await pool.query(
    `
    UPDATE car_master
    SET is_active = $1
    WHERE id = $2
      AND company_id = $3
    RETURNING id
    `,
    [is_active, carId, companyId]
  );

  if (!result.rows.length) {
    throw new Error('Car not found');
  }

  return {
    message: `Car ${is_active ? 'enabled' : 'disabled'} successfully`,
  };
};


// UPDATE CAR + RC BOOK
exports.updateCar = async (
  companyId,
  carId,
  data = {},
  rcBookFile = null
) => {
  const {
    car_number,
    model_name,
    max_capacity_cages,
  } = data;

  // Check whether anything was submitted
  if (
    car_number === undefined &&
    model_name === undefined &&
    max_capacity_cages === undefined &&
    !rcBookFile
  ) {
    throw new Error('Nothing to update');
  }

  // Validate car number uniqueness
  if (car_number) {
    const exists = await pool.query(
      `
      SELECT id
      FROM car_master
      WHERE company_id = $1
        AND car_number = $2
        AND id <> $3
      `,
      [companyId, car_number, carId]
    );

    if (exists.rows.length) {
      throw new Error('Car number already exists');
    }
  }

  // New RC Book path, or preserve existing document
  const rcBookUrl = rcBookFile
    ? `/uploads/car-rc/${rcBookFile.filename}`
    : null;

  const result = await pool.query(
    `
    UPDATE car_master
    SET
      car_number = COALESCE($1, car_number),
      model_name = COALESCE($2, model_name),
      max_capacity_cages = COALESCE($3, max_capacity_cages),
      rc_book_url = COALESCE($4, rc_book_url),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = $5
      AND company_id = $6
    RETURNING *
    `,
    [
      car_number || null,
      model_name || null,
      max_capacity_cages ?? null,
      rcBookUrl,
      carId,
      companyId,
    ]
  );

  if (!result.rows.length) {
    throw new Error('Car not found');
  }

  return {
    message: 'Car updated successfully',
    car: result.rows[0],
  };
};


// DELETE CAR
exports.deleteCar = async (
  companyId,
  carId
) => {
  const result = await pool.query(
    `
    DELETE FROM car_master
    WHERE id = $1
      AND company_id = $2
    RETURNING id
    `,
    [carId, companyId]
  );

  if (!result.rows.length) {
    throw new Error('Car not found');
  }

  return {
    message: 'Car deleted successfully',
  };
};


/* ========= FARMERS ========= */
exports.createFarmer = async (companyId, { name, mobile, farms }) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    if (!name || !name.trim()) {
      throw new Error('Farmer name is required');
    }

    if (!farms || farms.length === 0) {
      throw new Error('At least one farm is required');
    }

    // 1️⃣ Insert Farmer
    const farmerRes = await client.query(
      `
      INSERT INTO farmers (company_id, name, mobile)
      VALUES ($1,$2,$3)
      RETURNING id, name, mobile
      `,
      [companyId, name.trim(), mobile || null]
    );

    const farmer = farmerRes.rows[0];

    // 2️⃣ Insert Farms
    for (const farm of farms) {
      if (!farm.location || !farm.location.trim()) {
        continue; // skip empty farms
      }

      await client.query(
        `
        INSERT INTO farms (farmer_id, location, latitude, longitude)
        VALUES ($1,$2,$3,$4)
        `,
        [
          farmer.id,
          farm.location.trim(),
          farm.latitude || null,
          farm.longitude || null,
        ]
      );
    }

    await client.query('COMMIT');

    return {
      message: 'Farmer added successfully',
      farmer,
    };

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};


exports.getFarmers = async (companyId) => {
  const res = await pool.query(
    `
    SELECT 
      f.id AS farmer_id,
      f.name AS farmer_name,
      f.mobile,
      f.status,
      f.created_at,
      fa.id AS farm_id,
      fa.location,
      fa.latitude,
      fa.longitude
    FROM farmers f
    LEFT JOIN farms fa ON fa.farmer_id = f.id
    WHERE f.company_id = $1
    ORDER BY f.created_at DESC
    `,
    [companyId]
  );

  // Group farms under farmer
  const farmersMap = {};

  for (const row of res.rows) {
    if (!farmersMap[row.farmer_id]) {
      farmersMap[row.farmer_id] = {
        id: row.farmer_id,
        name: row.farmer_name,
        mobile: row.mobile,
        status: row.status,
        created_at: row.created_at,
        farms: [],
      };
    }

    if (row.farm_id) {
      farmersMap[row.farmer_id].farms.push({
        id: row.farm_id,
        name: row.farm_name,
        location: row.location,
        latitude: row.latitude,
        longitude: row.longitude,
      });
    }
  }

  return Object.values(farmersMap);
};


exports.updateFarmer = async (
  companyId,
  farmerId,
  { name, mobile, farms }
) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Verify the farmer exists and belongs to this company.
    const farmerResult = await client.query(
      `SELECT id
       FROM farmers
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [farmerId, companyId]
    );

    if (!farmerResult.rows.length) {
      throw new Error('Farmer not found');
    }

    // 2. Update basic farmer information.
    await client.query(
      `UPDATE farmers
       SET
         name = COALESCE($1, name),
         mobile = COALESCE($2, mobile)
       WHERE id = $3 AND company_id = $4`,
      [name ?? null, mobile ?? null, farmerId, companyId]
    );

    // If farms were not included, leave them unchanged.
    if (Array.isArray(farms)) {
      // Lock existing farms belonging to this farmer.
      const existingResult = await client.query(
        `SELECT id, location, latitude, longitude
         FROM farms
         WHERE farmer_id = $1
         FOR UPDATE`,
        [farmerId]
      );

      const existingFarmIds = new Set(
        existingResult.rows.map((farm) => String(farm.id))
      );

      const retainedFarmIds = new Set();

      for (const farm of farms) {
        if (!farm.location || !farm.location.trim()) {
          throw new Error('Farm location is required');
        }

        if (farm.id != null) {
          const farmId = String(farm.id);

          // Do not allow updating a farm belonging to another farmer.
          if (!existingFarmIds.has(farmId)) {
            throw new Error(
              `Farm ${farm.id} does not belong to this farmer`
            );
          }

          if (retainedFarmIds.has(farmId)) {
            throw new Error(`Duplicate farm ID: ${farm.id}`);
          }

          // Preserve the existing ID referenced by historical trips.
          await client.query(
            `UPDATE farms
             SET
               location = $1,
               latitude = $2,
               longitude = $3
             WHERE id = $4 AND farmer_id = $5`,
            [
              farm.location.trim(),
              farm.latitude ?? null,
              farm.longitude ?? null,
              farm.id,
              farmerId,
            ]
          );

          retainedFarmIds.add(farmId);
        } else {
          // New farm: create it without affecting existing trip references.
          const insertedFarm = await client.query(
            `INSERT INTO farms (
               farmer_id,
               location,
               latitude,
               longitude
             )
             VALUES ($1, $2, $3, $4)
             RETURNING id`,
            [
              farmerId,
              farm.location.trim(),
              farm.latitude ?? null,
              farm.longitude ?? null,
            ]
          );

          retainedFarmIds.add(String(insertedFarm.rows[0].id));
        }
      }

      // 3. Remove farms omitted from the submitted list only if no
      //    historical trip references them.
      const removedFarmIds = [...existingFarmIds].filter(
        (id) => !retainedFarmIds.has(id)
      );

      if (removedFarmIds.length > 0) {
        const referencedResult = await client.query(
          `SELECT DISTINCT farm_id
           FROM trips
           WHERE farm_id = ANY($1::int[])`,
          [removedFarmIds.map(Number)]
        );

        const referencedFarmIds = new Set(
          referencedResult.rows.map((row) => String(row.farm_id))
        );

        const protectedFarmIds = removedFarmIds.filter(
          (id) => referencedFarmIds.has(id)
        );

        // Never delete a farm used by historical trips.
        if (protectedFarmIds.length > 0) {
          throw new Error(
            `Cannot remove farm(s) ${protectedFarmIds.join(', ')} because historical trips reference them. Keep these farms in the submitted list.`
          );
        }

        await client.query(
          `DELETE FROM farms
           WHERE farmer_id = $1
             AND id = ANY($2::int[])`,
          [farmerId, removedFarmIds.map(Number)]
        );
      }
    }

    await client.query('COMMIT');

    return {
      message: 'Farmer updated successfully',
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};


exports.updateFarmLocation = async (
  companyId,
  farmId,
  { latitude, longitude }
) => {
  const res = await pool.query(
    `
    UPDATE farms f
    SET latitude=$1,
        longitude=$2
    FROM farmers fr
    WHERE f.id=$3
      AND f.farmer_id = fr.id
      AND fr.company_id=$4
    RETURNING f.id
    `,
    [latitude, longitude, farmId, companyId]
  );

  if (!res.rows.length) {
    throw new Error('Farm not found');
  }

  return {
    message: 'Farm location updated successfully',
  };
};

exports.updateFarmerStatus = async (companyId, farmerId, status) => {
  if (typeof status !== 'boolean') {
    throw new Error('Invalid status');
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1️⃣ Update Farmer
    const farmerRes = await client.query(
      `
      UPDATE farmers
      SET status = $1
      WHERE id = $2 AND company_id = $3
      RETURNING id
      `,
      [status, farmerId, companyId]
    );

    if (!farmerRes.rows.length) {
      throw new Error('Farmer not found');
    }

    // 2️⃣ Update All Related Farms
    await client.query(
      `
      UPDATE farms
      SET status = $1
      WHERE farmer_id = $2
      `,
      [status, farmerId]
    );

    await client.query('COMMIT');

    return {
      message: `Farmer ${status ? 'enabled' : 'disabled'} successfully`,
    };

  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

exports.deleteFarmer = async (companyId, farmerId) => {
  const res = await pool.query(
    `
    DELETE FROM farmers
    WHERE id=$1 AND company_id=$2
    RETURNING id
    `,
    [farmerId, companyId]
  );

  if (!res.rows.length) throw new Error('Farmer not found');

  return {
    message: 'Farmer deleted successfully',
  };
};

/* ========= CUSTOMERS ========= */
// helper: safely convert to number
const normalizeNumber = (value, defaultVal = 0) => {
  if (value === '' || value === null || value === undefined) return defaultVal;
  const num = Number(value);
  return Number.isNaN(num) ? defaultVal : num;
};


exports.createCustomer = async (companyId, data) => {
  const {
    custom_customer_code,
    name,
    shop_name,
    mobile,
    alternate_mobile,
    city,
    address,
    customer_type,
    credit_limit,
    credit_days,
    block_on_limit,
    payment_mode,
    upi_number,
    opening_balance,
    has_outstanding,
  } = data;

  if (!name || !mobile) {
    throw new Error('Name and mobile are required');
  }

  const outstanding =
    has_outstanding === true
      ? Number(opening_balance) || 0
      : 0;

  const res = await pool.query(
    `
      INSERT INTO customers (
        company_id,
        custom_customer_code,
        name,
        shop_name,
        mobile,
        alternate_mobile,
        city,
        address,
        customer_type,
        credit_limit,
        credit_days,
        block_on_limit,
        payment_mode,
        upi_number,
        outstanding
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15
      )
      RETURNING *
    `,
    [
      companyId,
      custom_customer_code || null,
      name,
      shop_name || null,
      mobile,
      alternate_mobile || null,
      city || null,
      address || null,
      customer_type || 'GREEN',

      credit_limit !== undefined && credit_limit !== null
        ? Number(credit_limit)
        : 0,

      credit_days !== undefined && credit_days !== null
        ? Number(credit_days)
        : 0,

      block_on_limit ?? true,
      payment_mode || 'CASH',
      upi_number || null,
      outstanding,
    ]
  );

  return {
    message: 'Customer added successfully',
    customer: res.rows[0],
  };
};


exports.getCustomers = async (companyId) => {
  const res = await pool.query(
    'SELECT * FROM customers WHERE company_id=$1 ORDER BY created_at DESC',
    [companyId]
  );
  return res.rows;
};

exports.updateCustomer = async (companyId, customerId, data) => {
  const {
    custom_customer_code,
    name,
    shop_name,
    mobile,
    alternate_mobile,
    city,
    address,
    customer_type,
    credit_limit,
    credit_days,
    block_on_limit,
    payment_mode,
    upi_number,
    has_outstanding,
    opening_balance,
  } = data;

  let outstandingValue = null;
  let updateOutstanding = false;

  if (has_outstanding === true) {
    outstandingValue = Number(opening_balance) || 0;
    updateOutstanding = true;
  }

  if (has_outstanding === false) {
    outstandingValue = 0;
    updateOutstanding = true;
  }

  const res = await pool.query(
    `
    UPDATE customers
SET
  custom_customer_code = COALESCE($1, custom_customer_code),
  name = COALESCE($2, name),
  shop_name = COALESCE($3, shop_name),
  mobile = COALESCE($4, mobile),
  alternate_mobile = COALESCE($5, alternate_mobile),
  city = COALESCE($6, city),
  address = COALESCE($7, address),
  customer_type = COALESCE($8, customer_type),
  credit_limit = COALESCE($9, credit_limit),
  credit_days = COALESCE($10, credit_days),
  block_on_limit = COALESCE($11, block_on_limit),
  payment_mode = COALESCE($12, payment_mode),
  upi_number = COALESCE($13, upi_number),
  outstanding = CASE
    WHEN $14 = true THEN $15
    ELSE outstanding
  END
WHERE id = $16
  AND company_id = $17
RETURNING *;
    `,
    [
      custom_customer_code, // $1
      name,                 // $2
      shop_name,            // $3
      mobile,               // $4
      alternate_mobile,     // $5
      city,                 // $6
      address,              // $7
      customer_type,        // $8
      credit_limit !== undefined ? Number(credit_limit) : null, // $9
      credit_days !== undefined ? Number(credit_days) : null,   // $10
      block_on_limit,       // $11
      payment_mode,         // $12
      upi_number,           // $13
      updateOutstanding,    // $14
      outstandingValue,     // $15
      customerId,           // $16
      companyId,            // $17
    ]
  );

  if (!res.rows.length) {
    throw new Error('Customer not found');
  }

  return {
    message: 'Customer updated successfully',
    customer: res.rows[0],
  };
};


exports.deleteCustomer = async (companyId, customerId) => {
  const res = await pool.query(
    `
    DELETE FROM customers
    WHERE id=$1 AND company_id=$2
    RETURNING id
    `,
    [customerId, companyId]
  );

  if (!res.rows.length) throw new Error('Customer not found');

  return {
    message: 'Customer deleted successfully',
  };
};

/**
 * NOTE:
 * Outstanding will later be calculated from SALES table.
 * Keeping this temporarily to avoid breaking existing API.
 */
exports.getCustomerOutstanding = async (companyId, customerId) => {
  const res = await pool.query(`
    SELECT 
      COALESCE(SUM(amount - paid_amount),0) AS outstanding
    FROM sales
    WHERE customer_id=$1
  `, [customerId]);

  return { customerId, outstanding: res.rows[0].outstanding };
};

exports.getAllCustomersOutstanding = async (companyId) => {

  const result = await pool.query(`
    SELECT
      id AS customer_id,
      custom_customer_code,
      name,
      mobile,
      outstanding,
      customer_type

    FROM customers
    WHERE company_id = $1
    ORDER BY outstanding DESC
  `, [companyId]);

  return result.rows;
};


/* ========= TRIPS (ORDERS TABLE) ========= */

/**
 * Assign trip: Trader/Manager assigns driver to farmer
 */

/* ========= CREATE TRIP ========= */


exports.createTrip = async (companyId, data) => {
  const {
    source_type = 'farmer',
    source_driver_id,
    farm_id,
    farm_name,
    driver_id,
    lifter_id,
    broker_id,
    total_birds,
    minimum_weight,
    approx_rate,
    trip_time,
    trip_date,
    contact_name,
    contact_phone,
    supervisor_number,
    on_filling_number,
    farm_location,
    farm_number,
  } = data;

  const toId = (value) => {
    if (value === undefined || value === null || value === '') {
      return null;
    }

    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : NaN;
  };

  const sourceType = String(source_type).toLowerCase();

  if (!['farmer', 'driver', 'broker'].includes(sourceType)) {
    throw new Error('Invalid source type');
  }

  const driverId = toId(driver_id);
  const lifterId = toId(lifter_id);
  let farmId = toId(farm_id);
  let sourceDriverId = toId(source_driver_id);
  let brokerId = toId(broker_id);

  const supervisorNumber = String(supervisor_number ?? '').trim();
  const onFillingNumber = String(on_filling_number ?? '').trim();
  const farmLocation = String(farm_location ?? '').trim();
  const farmNumber = String(farm_number ?? '').trim();
  const farmName = String(farm_name ?? '').trim();

  const isBrokerStageTwo =
    sourceType === 'broker' &&
    supervisorNumber !== '' &&
    Number.isInteger(driverId) &&
    driverId > 0 &&
    Number.isInteger(lifterId) &&
    lifterId > 0 &&
    onFillingNumber !== '' &&
    farmLocation !== '' &&
    farmNumber !== '';

  // Validate delivery driver ID.
  if (sourceType !== 'broker' || isBrokerStageTwo) {
    if (!Number.isInteger(driverId) || driverId <= 0) {
      throw new Error('Valid delivery partner is required');
    }
  } else if (
    driverId !== null &&
    (!Number.isInteger(driverId) || driverId <= 0)
  ) {
    throw new Error('Invalid delivery partner ID');
  }

  // Validate lifter ID if provided.
  if (
    lifter_id !== undefined &&
    lifter_id !== null &&
    lifter_id !== '' &&
    (!Number.isInteger(lifterId) || lifterId <= 0)
  ) {
    throw new Error('Invalid lifter ID');
  }

  // Farmer source validation.
  if (sourceType === 'farmer') {
    if (!Number.isInteger(farmId) || farmId <= 0) {
      throw new Error('Valid farm is required for farmer trips');
    }

    sourceDriverId = null;
    brokerId = null;
  }

  // Driver source validation.
  if (sourceType === 'driver') {
    if (!Number.isInteger(sourceDriverId) || sourceDriverId <= 0) {
      throw new Error('Valid source driver is required');
    }

    farmId = null;
    brokerId = null;
  }

  // Broker source validation.
  if (sourceType === 'broker') {
    if (!Number.isInteger(brokerId) || brokerId <= 0) {
      throw new Error('Please select a broker');
    }

    farmId = null;
    sourceDriverId = null;

    const brokerResult = await pool.query(
      `SELECT id
       FROM brokers
       WHERE id = $1 AND company_id = $2`,
      [brokerId, companyId]
    );

    if (!brokerResult.rows.length) {
      throw new Error('Broker not found for this company');
    }

    if (isBrokerStageTwo) {
      if (!Number.isInteger(driverId) || driverId <= 0) {
        throw new Error('Valid delivery partner is required');
      }

      if (!Number.isInteger(lifterId) || lifterId <= 0) {
        throw new Error('Valid lifter is required for broker Stage 2');
      }

      if (!onFillingNumber) {
        throw new Error('On-filling number is required');
      }

      if (!farmLocation) {
        throw new Error('Farm location is required');
      }

      if (!farmNumber) {
        throw new Error('Farm number is required');
      }

      if (!farmName) {
        throw new Error('Farm name is required');
      }
    }
  }

  // Validate the delivery driver's assigned vehicle.
  // Broker Stage 1 is allowed without a delivery driver.
  // For driver-source trips, validate driverId only,
  // NOT sourceDriverId.
  if (sourceType !== 'broker' || isBrokerStageTwo) {
    await validateDeliveryDriverCar(companyId, driverId);
  }

  // Validate total birds.
  if (
    total_birds === undefined ||
    total_birds === null ||
    total_birds === '' ||
    !Number.isInteger(Number(total_birds)) ||
    Number(total_birds) <= 0
  ) {
    throw new Error('Total birds must be a positive whole number');
  }

  if (!trip_date || !trip_time) {
    throw new Error('Trip date and time are required');
  }

  if (contact_phone && !/^\d{10}$/.test(String(contact_phone))) {
    throw new Error('Contact phone must be 10 digits');
  }

  const numericWeight =
    minimum_weight === undefined ||
    minimum_weight === null ||
    minimum_weight === ''
      ? null
      : Number(minimum_weight);

  if (
    numericWeight !== null &&
    (!Number.isFinite(numericWeight) || numericWeight < 0)
  ) {
    throw new Error(
      'Minimum weight must be a valid non-negative number'
    );
  }

  const numericRate =
    approx_rate === undefined ||
    approx_rate === null ||
    approx_rate === ''
      ? null
      : Number(approx_rate);

  if (
    numericRate !== null &&
    (!Number.isFinite(numericRate) || numericRate < 0)
  ) {
    throw new Error(
      'Approximate rate must be a valid non-negative number'
    );
  }

  const result = await pool.query(
    `INSERT INTO trips (
      company_id,
      source_type,
      source_driver_id,
      farm_id,
      farm_name,
      driver_id,
      lifter_id,
      broker_id,
      total_birds,
      minimum_weight,
      approx_rate,
      trip_time,
      trip_date,
      contact_name,
      contact_phone,
      supervisor_number,
      on_filling_number,
      farm_location,
      farm_number
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
      $11, $12, $13, $14, $15, $16, $17, $18, $19
    )
    RETURNING *`,
    [
      companyId,
      sourceType,
      sourceDriverId,
      farmId,
      sourceType === 'broker' ? farmName || null : null,
      driverId,
      lifterId,
      brokerId,
      Number(total_birds),
      numericWeight,
      numericRate,
      trip_time,
      trip_date,
      contact_name || null,
      contact_phone || null,
      supervisorNumber || null,
      onFillingNumber || null,
      farmLocation || null,
      farmNumber || null,
    ]
  );

  return result.rows[0];
};


/* ========= GET TRIPS ========= */

exports.getTrips = async (companyId) => {
  const result = await pool.query(
    `SELECT
      t.id,
      t.company_id,
      t.source_type,
      t.source_driver_id,
      sourceDriver.name AS source_driver_name,
      sourceDriver.mobile AS source_driver_mobile,

      t.farm_id,
      t.farm_name,
      COALESCE(t.farm_location, fa.location) AS farm_location,
      fa.latitude AS farm_latitude,
      fa.longitude AS farm_longitude,

      f.id AS farmer_id,
      f.name AS farmer_name,
      f.mobile AS farmer_mobile,

      t.driver_id,
      u.name AS driver_name,
      u.mobile AS driver_mobile,

      t.lifter_id,
      lifter.name AS lifter_name,
      lifter.mobile AS lifter_mobile,

      t.broker_id,
      b.name AS broker_name,
      b.number AS broker_number,

      t.minimum_weight,
      t.supervisor_number,
      t.on_filling_number,
      t.farm_number,

      t.total_birds,
      t.total_weight,
      t.approx_rate,
      t.trip_date,
      t.trip_time,

      t.contact_name,
      t.contact_phone,

      t.status,
      t.is_verified,
      t.created_at,
      t.closed_at

    FROM trips t

    LEFT JOIN farms fa
      ON fa.id = t.farm_id

    LEFT JOIN farmers f
      ON f.id = fa.farmer_id
     AND f.company_id = t.company_id

    LEFT JOIN users u
      ON u.id = t.driver_id
     AND u.company_id = t.company_id

    LEFT JOIN users lifter
      ON lifter.id = t.lifter_id
     AND lifter.company_id = t.company_id

    LEFT JOIN users sourceDriver
      ON sourceDriver.id = t.source_driver_id
     AND sourceDriver.company_id = t.company_id

    LEFT JOIN brokers b
      ON b.id = t.broker_id
     AND b.company_id = t.company_id

    WHERE t.company_id = $1

    ORDER BY t.trip_date DESC, t.trip_time DESC`,
    [companyId]
  );

  return result.rows;
};


/* ========= UPDATE TRIP ========= */


exports.updateTrip = async (companyId, tripId, data) => {
  const has = (key) =>
    Object.prototype.hasOwnProperty.call(data, key);

  const existingResult = await pool.query(
    `SELECT *
     FROM trips
     WHERE id = $1 AND company_id = $2`,
    [tripId, companyId]
  );

  if (!existingResult.rows.length) {
    throw new Error('Trip not found');
  }

  const existing = existingResult.rows[0];

  if (existing.status === 'CLOSED') {
    throw new Error('Cannot update a closed trip');
  }

  const toId = (value) => {
    if (value === undefined || value === null || value === '') {
      return null;
    }

    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : NaN;
  };

  const sourceType = String(
    has('source_type') ? data.source_type : existing.source_type
  ).toLowerCase();

  if (!['farmer', 'driver', 'broker'].includes(sourceType)) {
    throw new Error('Invalid source type');
  }

  const sourceChanged = sourceType !== existing.source_type;

  let farmId = sourceChanged
    ? toId(sourceType === 'farmer' ? data.farm_id : null)
    : has('farm_id')
      ? toId(data.farm_id)
      : toId(existing.farm_id);

  let sourceDriverId = sourceChanged
    ? toId(sourceType === 'driver' ? data.source_driver_id : null)
    : has('source_driver_id')
      ? toId(data.source_driver_id)
      : toId(existing.source_driver_id);

  let brokerId = sourceChanged
    ? toId(sourceType === 'broker' ? data.broker_id : null)
    : has('broker_id')
      ? toId(data.broker_id)
      : toId(existing.broker_id);

  if (sourceType !== 'farmer') farmId = null;
  if (sourceType !== 'driver') sourceDriverId = null;
  if (sourceType !== 'broker') brokerId = null;

  if (
    sourceType === 'farmer' &&
    (!Number.isInteger(farmId) || farmId <= 0)
  ) {
    throw new Error('Valid farm is required for farmer trips');
  }

  if (
    sourceType === 'driver' &&
    (!Number.isInteger(sourceDriverId) || sourceDriverId <= 0)
  ) {
    throw new Error('Valid source driver is required');
  }

  if (
    sourceType === 'broker' &&
    (!Number.isInteger(brokerId) || brokerId <= 0)
  ) {
    throw new Error('Please select a broker');
  }

  if (sourceType === 'broker') {
    const brokerResult = await pool.query(
      `SELECT id
       FROM brokers
       WHERE id = $1 AND company_id = $2`,
      [brokerId, companyId]
    );

    if (!brokerResult.rows.length) {
      throw new Error('Broker not found for this company');
    }
  }

  const driverId = has('driver_id')
    ? toId(data.driver_id)
    : toId(existing.driver_id);

  const lifterId = has('lifter_id')
    ? toId(data.lifter_id)
    : toId(existing.lifter_id);

  if (
    has('lifter_id') &&
    data.lifter_id !== null &&
    data.lifter_id !== '' &&
    (!Number.isInteger(lifterId) || lifterId <= 0)
  ) {
    throw new Error('Invalid lifter ID');
  }

  const valueOrExisting = (key, existingValue) =>
    has(key) ? data[key] : existingValue;

  const supervisorNumber = String(
    valueOrExisting('supervisor_number', existing.supervisor_number) ?? ''
  ).trim();

  const onFillingNumber = String(
    valueOrExisting('on_filling_number', existing.on_filling_number) ?? ''
  ).trim();

  const farmLocation = String(
    valueOrExisting('farm_location', existing.farm_location) ?? ''
  ).trim();

  const farmNumber = String(
    valueOrExisting('farm_number', existing.farm_number) ?? ''
  ).trim();

  const farmName = String(
    valueOrExisting('farm_name', existing.farm_name) ?? ''
  ).trim();

  const isBrokerStageTwo =
    sourceType === 'broker' && supervisorNumber !== '';

  if (sourceType !== 'broker' || isBrokerStageTwo) {
    if (!Number.isInteger(driverId) || driverId <= 0) {
      throw new Error('Valid delivery partner is required');
    }
  } else if (
    driverId !== null &&
    (!Number.isInteger(driverId) || driverId <= 0)
  ) {
    throw new Error('Invalid delivery partner ID');
  }

  if (isBrokerStageTwo) {
    if (!Number.isInteger(lifterId) || lifterId <= 0) {
      throw new Error('Valid lifter is required for broker Stage 2');
    }

    if (!onFillingNumber) {
      throw new Error('On-filling number is required');
    }

    if (!farmName) {
      throw new Error('Farm name is required');
    }

    if (!farmLocation) {
      throw new Error('Farm location is required');
    }

    if (!farmNumber) {
      throw new Error('Farm number is required');
    }
  }

  // Validate delivery driver's vehicle when:
  // 1. A delivery driver is assigned or changed.
  // 2. The trip source is changed.
  // 3. Broker Stage 2 is being completed.
  //
  // Broker Stage 1 remains allowed without vehicle validation.
  // source_driver_id is never validated for vehicle assignment.

  const isCompletingBrokerStageTwo =
    sourceType === 'broker' &&
    isBrokerStageTwo &&
    String(existing.supervisor_number ?? '').trim() === '';

  const shouldValidateDeliveryDriver =
    sourceType !== 'broker'
      ? has('driver_id') || sourceChanged
      : sourceChanged ||
        isCompletingBrokerStageTwo ||
        (isBrokerStageTwo && has('driver_id'));

  if (
    shouldValidateDeliveryDriver &&
    (sourceType !== 'broker' || isBrokerStageTwo)
  ) {
    await validateDeliveryDriverCar(companyId, driverId);
  }

  const totalBirds = has('total_birds')
    ? Number(data.total_birds)
    : Number(existing.total_birds);

  if (!Number.isInteger(totalBirds) || totalBirds <= 0) {
    throw new Error('Total birds must be a positive whole number');
  }

  const minimumWeight = has('minimum_weight')
    ? data.minimum_weight === '' ||
      data.minimum_weight === null ||
      data.minimum_weight === undefined
      ? null
      : Number(data.minimum_weight)
    : existing.minimum_weight;

  if (
    minimumWeight !== null &&
    (!Number.isFinite(Number(minimumWeight)) || Number(minimumWeight) < 0)
  ) {
    throw new Error('Minimum weight must be a valid non-negative number');
  }

  const approxRate = has('approx_rate')
    ? data.approx_rate === '' ||
      data.approx_rate === null ||
      data.approx_rate === undefined
      ? null
      : Number(data.approx_rate)
    : existing.approx_rate;

  if (
    approxRate !== null &&
    (!Number.isFinite(Number(approxRate)) || Number(approxRate) < 0)
  ) {
    throw new Error('Approximate rate must be a valid non-negative number');
  }

  const contactPhone = valueOrExisting(
    'contact_phone',
    existing.contact_phone
  );

  if (contactPhone && !/^\d{10}$/.test(String(contactPhone))) {
    throw new Error('Contact phone must be 10 digits');
  }

  const tripDate = valueOrExisting('trip_date', existing.trip_date);
  const tripTime = valueOrExisting('trip_time', existing.trip_time);

  if (!tripDate || !tripTime) {
    throw new Error('Trip date and time are required');
  }

  const result = await pool.query(
    `UPDATE trips
     SET
       source_type = $1,
       source_driver_id = $2,
       farm_id = $3,
       farm_name = $4,
       driver_id = $5,
       lifter_id = $6,
       broker_id = $7,
       total_birds = $8,
       minimum_weight = $9,
       approx_rate = $10,
       trip_date = $11,
       trip_time = $12,
       contact_name = $13,
       contact_phone = $14,
       supervisor_number = $15,
       on_filling_number = $16,
       farm_location = $17,
       farm_number = $18
     WHERE id = $19
       AND company_id = $20
       AND status <> 'CLOSED'
     RETURNING *`,
    [
      sourceType,
      sourceDriverId,
      farmId,
      sourceType === 'broker' ? farmName || null : null,
      driverId,
      lifterId,
      brokerId,
      totalBirds,
      minimumWeight,
      approxRate,
      tripDate,
      tripTime,
      valueOrExisting('contact_name', existing.contact_name) || null,
      contactPhone || null,
      supervisorNumber || null,
      onFillingNumber || null,
      farmLocation || null,
      farmNumber || null,
      tripId,
      companyId,
    ]
  );

  if (!result.rows.length) {
    throw new Error('Trip not found or already closed');
  }

  return {
    message: 'Trip updated successfully',
    trip: result.rows[0],
  };
};




exports.deleteTrip = async (companyId, tripId) => {
  const res = await pool.query(
    `
    DELETE FROM trips
    WHERE id = $1
      AND company_id = $2
      AND status != 'CLOSED'
    RETURNING id
    `,
    [tripId, companyId]
  );

  if (!res.rows.length) {
    throw new Error('Trip not found or already closed');
  }

  return {
    message: 'Trip deleted successfully',
  };
};


exports.getTripSales = async (companyId, tripId) => {
  const res = await pool.query(
    `
      SELECT
        s.id,
        s.trip_id,
        s.sale_target_type,

        s.customer_id,
        c.name AS customer_name,

        s.target_driver_id,
        u.name AS driver_name,

        CASE
          WHEN s.sale_target_type = 'DRIVER'
            THEN u.name
          ELSE c.name
        END AS buyer_name,

        s.cage_number,
        s.sell_type,
        s.bird_count,
        s.weight,

        s.rate,
        s.total_amount,

        s.original_rate,
        s.original_total_amount,

        s.verification_status,
        s.verified_at,
        s.verified_by,
        verifier.name AS verified_by_name,

        s.payment_mode,
        COALESCE(s.cash_amount, 0) AS cash_amount,
        COALESCE(s.upi_amount, 0) AS upi_amount,

        s.created_at

      FROM sales s

      LEFT JOIN customers c
        ON c.id = s.customer_id

      LEFT JOIN users u
        ON u.id = s.target_driver_id

      LEFT JOIN users verifier
        ON verifier.id = s.verified_by

      JOIN trips t
        ON t.id = s.trip_id

      WHERE s.trip_id = $1
        AND t.company_id = $2
        AND UPPER(COALESCE(s.sell_type, '')) <> 'PAYMENT'

      ORDER BY s.cage_number, s.created_at ASC
    `,
    [tripId, companyId]
  );

  return res.rows;
};


/* ========= VERIFY TRIP SALE ========= */

exports.verifyTripSale = async (
  companyId,
  tripId,
  saleId,
  { action, rate },
  verifiedBy
) => {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const verificationAction = String(action || '').toUpperCase();

    if (!['APPROVE', 'REJECT'].includes(verificationAction)) {
      throw new Error('Action must be APPROVE or REJECT');
    }

    // 1. Lock and validate trip.
    const tripRes = await client.query(
      `
        SELECT id, status
        FROM trips
        WHERE id = $1
          AND company_id = $2
        FOR UPDATE
      `,
      [tripId, companyId]
    );

    if (!tripRes.rows.length) {
      throw new Error('Trip not found');
    }

    const trip = tripRes.rows[0];

    if (trip.status !== 'LIFTED') {
      throw new Error('Only lifted trips can have sales verified');
    }

    // 2. Lock the sale.
    const saleRes = await client.query(
      `
        SELECT
          id,
          trip_id,
          customer_id,
          sell_type,
          weight,
          rate,
          total_amount,
          original_rate,
          original_total_amount,
          verification_status
        FROM sales
        WHERE id = $1
          AND trip_id = $2
          AND UPPER(COALESCE(sell_type, '')) <> 'PAYMENT'
        FOR UPDATE
      `,
      [saleId, tripId]
    );

    if (!saleRes.rows.length) {
      throw new Error('Sale not found');
    }

    const sale = saleRes.rows[0];

    if (sale.verification_status !== 'PENDING') {
      throw new Error(
        `Sale has already been ${String(
          sale.verification_status || 'processed'
        ).toLowerCase()}`
      );
    }

    // 3. REJECT: preserve original sale values and customer balance.
    if (verificationAction === 'REJECT') {
      const rejectedRes = await client.query(
        `
          UPDATE sales
          SET
            verification_status = 'REJECTED',
            verified_at = NOW(),
            verified_by = $1
          WHERE id = $2
          RETURNING *
        `,
        [verifiedBy, saleId]
      );

      await client.query('COMMIT');
      transactionStarted = false;

      return {
        message: 'Sale rejected successfully',
        action: 'REJECTED',
        sale: rejectedRes.rows[0],
        outstanding_adjustment: 0,
      };
    }

    // 4. APPROVE: validate revised rate.
    const revisedRate = Number(rate);

    if (!Number.isFinite(revisedRate) || revisedRate <= 0) {
      throw new Error('A valid rate greater than zero is required');
    }

    // Calculate amount and difference using PostgreSQL numeric arithmetic.
    const calculationRes = await client.query(
      `
        SELECT
          ROUND($1::numeric, 2) AS revised_rate,
          ROUND($2::numeric * $1::numeric, 2) AS revised_total,
          ROUND(
            ($2::numeric * $1::numeric) - $3::numeric,
            2
          ) AS amount_difference
      `,
      [revisedRate, sale.weight, sale.total_amount]
    );

    const calculation = calculationRes.rows[0];

    const revisedTotal = calculation.revised_total;
    const amountDifference = calculation.amount_difference;

    // 5. Update customer outstanding only for customer sales.
    let updatedOutstanding = null;

    if (sale.customer_id !== null) {
      const customerRes = await client.query(
        `
          SELECT id, outstanding
          FROM customers
          WHERE id = $1
            AND company_id = $2
          FOR UPDATE
        `,
        [sale.customer_id, companyId]
      );

      if (!customerRes.rows.length) {
        throw new Error('Customer not found for this company');
      }

      const balanceRes = await client.query(
        `
          UPDATE customers
          SET outstanding = ROUND(
            COALESCE(outstanding, 0)::numeric + $1::numeric,
            2
          )
          WHERE id = $2
            AND company_id = $3
          RETURNING outstanding
        `,
        [amountDifference, sale.customer_id, companyId]
      );

      updatedOutstanding = balanceRes.rows[0].outstanding;
    }

    // 6. Approve sale with revised rate and amount.
    const approvedRes = await client.query(
      `
        UPDATE sales
        SET
          rate = $1,
          total_amount = $2,
          verification_status = 'APPROVED',
          verified_at = NOW(),
          verified_by = $3
        WHERE id = $4
        RETURNING *
      `,
      [
        calculation.revised_rate,
        revisedTotal,
        verifiedBy,
        saleId,
      ]
    );

    await client.query('COMMIT');
    transactionStarted = false;

    return {
      message: 'Sale approved successfully',
      action: 'APPROVED',
      sale: approvedRes.rows[0],
      original_total_amount: sale.total_amount,
      revised_total_amount: revisedTotal,
      outstanding_adjustment: amountDifference,
      outstanding: updatedOutstanding,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Verification rollback failed:', rollbackError);
      }
    }

    throw error;
  } finally {
    client.release();
  }
};

/* ========= DAY CLOSE ========= */

/* ========= DAY CLOSE ========= */

exports.closeDay = async (
  companyId,
  tripId,
  {
    diesel_expense = 0,
    other_expense = 0,
    driver_expense = 0,
    purchase_rate_per_kg = 0,
  }
) => {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    // 1. Lock trip and validate status.
    const tripRes = await client.query(
      `
        SELECT id, status
        FROM trips
        WHERE id = $1
          AND company_id = $2
        FOR UPDATE
      `,
      [tripId, companyId]
    );

    if (!tripRes.rows.length) {
      throw new Error('Trip not found');
    }

    const trip = tripRes.rows[0];

    if (trip.status === 'CLOSED') {
      throw new Error('Trip already closed');
    }

    if (trip.status !== 'LIFTED') {
      throw new Error('Trip is not ready to close');
    }

    // 2. Check for pending actual sales.
    const pendingRes = await client.query(
      `
        SELECT COUNT(*) AS pending_count
        FROM sales
        WHERE trip_id = $1
          AND UPPER(COALESCE(sell_type, '')) <> 'PAYMENT'
          AND verification_status = 'PENDING'
      `,
      [tripId]
    );

    const pendingCount = Number(
      pendingRes.rows[0].pending_count
    );

    if (pendingCount > 0) {
      throw new Error(
        `Cannot close day. ${pendingCount} sale(s) are still pending verification.`
      );
    }

    // 3. Save expenses.
    await client.query(
      `
        INSERT INTO expenses (
          trip_id,
          diesel_expense,
          other_expense,
          driver_expense,
          purchase_rate_per_kg,
          created_at
        )
        VALUES ($1, $2, $3, $4, $5, NOW())
      `,
      [
        tripId,
        diesel_expense,
        other_expense,
        driver_expense,
        purchase_rate_per_kg,
      ]
    );

    // 4. Close trip.
    await client.query(
      `
        UPDATE trips
        SET
          status = 'CLOSED',
          closed_at = NOW()
        WHERE id = $1
          AND company_id = $2
      `,
      [tripId, companyId]
    );

    await client.query('COMMIT');
    transactionStarted = false;

    return {
      message: 'Day closed successfully',
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Day close rollback failed:', rollbackError);
      }
    }

    throw error;
  } finally {
    client.release();
  }
};

exports.getTripExpenses = async (companyId, tripId) => {

  const result = await pool.query(
    `SELECT 
        id,
        diesel_expense,
        driver_expense,
        other_expense,
        purchase_rate_per_kg,
        created_at
     FROM expenses
     WHERE trip_id = $1
     ORDER BY created_at ASC`,
    [tripId]
  );

  return result.rows;
};


/* ========= DASHBOARD ========= */
exports.getDashboard = async (companyId) => {
  const [
    countsResult,
    dashboardStatsResult,
    weeklySalesResult,
    paymentSplitResult,
    tripStatusResult,
    topPendingCustomersResult,
    topDriversResult,
  ] = await Promise.all([

    // ===================== SUMMARY COUNTS =====================
    pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users
          WHERE company_id = $1
          AND role = 'DRIVER') AS total_drivers,

        (SELECT COUNT(*)
          FROM farmers
          WHERE company_id = $1) AS total_farmers,

        (SELECT COUNT(*)
          FROM customers
          WHERE company_id = $1) AS total_customers,

        (SELECT COUNT(*)
          FROM trips
          WHERE company_id = $1
          AND status != 'CLOSED') AS active_trips
    `, [companyId]),

    // ===================== DASHBOARD STATS =====================
    pool.query(`
      SELECT

        -- Today's Sales
        COALESCE(
          SUM(
            CASE
              WHEN s.created_at::date = CURRENT_DATE
              THEN s.total_amount
              ELSE 0
            END
          ),
          0
        ) AS today_sales,

        -- Today's Collection
        COALESCE(
          SUM(
            CASE
              WHEN s.created_at::date = CURRENT_DATE
              THEN COALESCE(s.cash_amount,0)
                   + COALESCE(s.upi_amount,0)
              ELSE 0
            END
          ),
          0
        ) AS today_collection,

        -- Today's Pending
        COALESCE(
          SUM(
            CASE
              WHEN s.created_at::date = CURRENT_DATE
              THEN
                s.total_amount -
                (
                  COALESCE(s.cash_amount,0)
                  + COALESCE(s.upi_amount,0)
                )
              ELSE 0
            END
          ),
          0
        ) AS today_pending,

        -- Birds Sold Today
        COALESCE(
          SUM(
            CASE
              WHEN s.created_at::date = CURRENT_DATE
              THEN COALESCE(s.bird_count,0)
              ELSE 0
            END
          ),
          0
        ) AS birds_sold_today,

        -- Total Pending
        COALESCE(
          SUM(
            s.total_amount -
            (
              COALESCE(s.cash_amount,0)
              + COALESCE(s.upi_amount,0)
            )
          ),
          0
        ) AS total_pending

      FROM sales s
      JOIN trips t
        ON t.id = s.trip_id

      WHERE t.company_id = $1
    `, [companyId]),

    // ===================== WEEKLY SALES =====================
    pool.query(`
      SELECT
        DATE(s.created_at) AS sale_date,

        COALESCE(SUM(s.total_amount),0) AS total_sales,

        COALESCE(
          SUM(
            COALESCE(s.cash_amount,0)
            + COALESCE(s.upi_amount,0)
          ),
          0
        ) AS total_collected

      FROM sales s

      JOIN trips t
        ON t.id = s.trip_id

      WHERE t.company_id = $1
        AND s.created_at >= CURRENT_DATE - INTERVAL '7 days'

      GROUP BY DATE(s.created_at)

      ORDER BY sale_date
    `, [companyId]),

    // ===================== PAYMENT SPLIT =====================
    pool.query(`
      SELECT
        'CASH' AS payment_mode,
        COALESCE(SUM(s.cash_amount),0) AS total_amount

      FROM sales s
      JOIN trips t ON t.id = s.trip_id

      WHERE t.company_id = $1

      UNION ALL

      SELECT
        'UPI' AS payment_mode,
        COALESCE(SUM(s.upi_amount),0) AS total_amount

      FROM sales s
      JOIN trips t ON t.id = s.trip_id

      WHERE t.company_id = $1
    `, [companyId]),

    // ===================== TRIP STATUS =====================
    pool.query(`
      SELECT
        status,
        COUNT(*) AS count,

        MAX(
          CASE
            WHEN status = 'CLOSED'
            THEN closed_at
            ELSE created_at
          END
        ) AS action_time

      FROM trips

      WHERE company_id = $1

      GROUP BY status
    `, [companyId]),

    // ===================== TOP PENDING CUSTOMERS =====================
    pool.query(`
      SELECT
        c.id,
        c.name,

        COALESCE(
          SUM(
            s.total_amount -
            (
              COALESCE(s.cash_amount,0)
              + COALESCE(s.upi_amount,0)
            )
          ),
          0
        ) AS pending_amount

      FROM sales s

      JOIN customers c
        ON c.id = s.customer_id

      JOIN trips t
        ON t.id = s.trip_id

      WHERE t.company_id = $1

      GROUP BY
        c.id,
        c.name

      HAVING
        SUM(
          s.total_amount -
          (
            COALESCE(s.cash_amount,0)
            + COALESCE(s.upi_amount,0)
          )
        ) > 0

      ORDER BY pending_amount DESC

      LIMIT 5
    `, [companyId]),

    // ===================== TOP DRIVERS =====================
    pool.query(`
      SELECT
        u.id,
        u.name,

        COUNT(DISTINCT t.id) AS total_trips,

        COALESCE(
          SUM(s.total_amount),
          0
        ) AS total_sales

      FROM users u

      LEFT JOIN trips t
        ON t.driver_id = u.id

      LEFT JOIN sales s
        ON s.trip_id = t.id

      WHERE
        u.company_id = $1
        AND u.role = 'DRIVER'

      GROUP BY
        u.id,
        u.name

      ORDER BY total_sales DESC

      LIMIT 5
    `, [companyId])

  ]);

  return {
    summary: {
      ...countsResult.rows[0],
      ...dashboardStatsResult.rows[0]
    },

    weeklySales: weeklySalesResult.rows,

    paymentSplit: paymentSplitResult.rows,

    tripStatus: tripStatusResult.rows,

    topPendingCustomers: topPendingCustomersResult.rows,

    topDrivers: topDriversResult.rows
  };
};


exports.creditCustomer = async (companyId, customerId, amount) => {

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 🔒 Lock row
    const customerRes = await client.query(
      `
      SELECT outstanding 
      FROM customers 
      WHERE id = $1 AND company_id = $2
      FOR UPDATE
      `,
      [customerId, companyId]
    );

    if (customerRes.rows.length === 0) {
      throw new Error('Customer not found');
    }

    const currentOutstanding = Number(customerRes.rows[0].outstanding);

    if (amount > currentOutstanding) {
      throw new Error('Credit amount cannot exceed outstanding');
    }

    const newOutstanding = currentOutstanding - amount;

    // ✅ Update outstanding
    const updateRes = await client.query(
      `
      UPDATE customers
      SET outstanding = $1
      WHERE id = $2
      RETURNING id, name, outstanding
      `,
      [newOutstanding, customerId]
    );

    await client.query('COMMIT');

    return {
      message: 'Credit applied successfully',
      customer: updateRes.rows[0],
    };

  } catch (error) {

    await client.query('ROLLBACK');
    throw error;

  } finally {
    client.release();
  }
};


exports.getSalesReport = async (companyId, filters) => {
  const {
    startDate,
    endDate,
    customerId,
    farmerId,
    driverId,
    groupBy,
  } = filters;

  let groupSelect = '';
  let groupBySQL = '';
  let orderBy = '';

  switch (groupBy) {

    // ================= DATE WISE =================
    case 'DATE':
      groupSelect = `
        s.created_at::date AS group_key
      `;
      groupBySQL = `
        GROUP BY s.created_at::date
      `;
      orderBy = `group_key DESC`;
      break;

    // ================= CUSTOMER WISE =================
    case 'CUSTOMER':
      groupSelect = `
        c.id AS group_id,
        c.name AS group_key
      `;
      groupBySQL = `
        GROUP BY c.id, c.name
      `;
      orderBy = `group_key ASC`;
      break;

    // ================= FARMER WISE =================
    case 'FARMER':
      groupSelect = `
        f.id AS group_id,
        f.name AS group_key
      `;
      groupBySQL = `
        GROUP BY f.id, f.name
      `;
      orderBy = `group_key ASC`;
      break;

    // ================= DRIVER WISE =================
    case 'DRIVER':
      groupSelect = `
        u.id AS group_id,
        u.name AS group_key
      `;
      groupBySQL = `
        GROUP BY u.id, u.name
      `;
      orderBy = `group_key ASC`;
      break;

    // ================= OVERALL SUMMARY =================
    default:
      groupSelect = `
        'ALL' AS group_key
      `;
      groupBySQL = '';
      orderBy = '';
      break;
  }

  const query = `
    SELECT

      ${groupSelect},

      COUNT(s.id) AS total_transactions,

      COALESCE(SUM(s.total_amount),0) AS total_sales,

      COALESCE(SUM(s.cash_amount),0) AS cash_received,

      COALESCE(SUM(s.upi_amount),0) AS upi_received,

      COALESCE(
        SUM(s.total_amount)
        -
        SUM(COALESCE(s.cash_amount,0) + COALESCE(s.upi_amount,0)),
        0
      ) AS pending_amount

    FROM sales s

    JOIN trips t ON t.id = s.trip_id
    JOIN customers c ON c.id = s.customer_id
    JOIN farmers f ON f.id = t.farmer_id
    JOIN users u ON u.id = t.driver_id

    WHERE t.company_id = $1

      AND ($2::date IS NULL OR s.created_at::date >= $2)
      AND ($3::date IS NULL OR s.created_at::date <= $3)
      AND ($4::int IS NULL OR s.customer_id = $4)
      AND ($5::int IS NULL OR t.farmer_id = $5)
      AND ($6::int IS NULL OR t.driver_id = $6)

    ${groupBySQL}

    ${orderBy ? `ORDER BY ${orderBy}` : ''}
  `;

  const res = await pool.query(query, [
    companyId,
    startDate || null,
    endDate || null,
    customerId || null,
    farmerId || null,
    driverId || null,
  ]);

  // ================= GRAND TOTAL SUMMARY =================

  const summary = res.rows.reduce(
    (acc, row) => {
      acc.total_sales += Number(row.total_sales || 0);
      acc.cash_received += Number(row.cash_received || 0);
      acc.upi_received += Number(row.upi_received || 0);
      acc.pending += Number(row.pending_amount || 0);
      acc.total_transactions += Number(row.total_transactions || 0);
      return acc;
    },
    {
      total_sales: 0,
      cash_received: 0,
      upi_received: 0,
      pending: 0,
      total_transactions: 0,
    }
  );

  return {
    filters,
    summary,
    rows: res.rows,
  };
};

exports.getTripReport = async (companyId, filters = {}) => {
  const {
    startDate = null,
    endDate = null,
    farmerId = null,
    driverId = null,
  } = filters;

  const result = await pool.query(
    `
    SELECT
      t.id AS trip_id,
      t.trip_date,
      t.total_birds,
      t.farm_id,

      f.id AS farmer_id,
      f.name AS farmer_name,
      f.mobile AS farmer_mobile,

      fa.location AS farm_name,
      fa.location AS farm_location,

      u.name AS driver_name,

      COALESCE(s.total_sales, 0) AS total_sales,
      COALESCE(s.cash_received, 0) AS cash_received,
      COALESCE(s.upi_received, 0) AS upi_received,
      COALESCE(s.pending_amount, 0) AS pending_amount,
      COALESCE(s.total_weight, 0) AS total_weight,

      COALESCE(e.diesel_expense, 0) AS diesel_expense,
      COALESCE(e.driver_expense, 0) AS driver_expense,
      COALESCE(e.other_expense, 0) AS other_expense,
      COALESCE(e.purchase_rate_per_kg, 0) AS purchase_rate_per_kg,
      e.expense_created_at,

      COALESCE(s.total_weight, 0)
        * COALESCE(e.purchase_rate_per_kg, 0) AS purchase_cost,

      COALESCE(e.diesel_expense, 0)
        + COALESCE(e.driver_expense, 0)
        + COALESCE(e.other_expense, 0) AS total_expense,

      COALESCE(s.total_sales, 0)
        - (
            COALESCE(s.total_weight, 0)
            * COALESCE(e.purchase_rate_per_kg, 0)
          )
        - (
            COALESCE(e.diesel_expense, 0)
            + COALESCE(e.driver_expense, 0)
            + COALESCE(e.other_expense, 0)
          ) AS profit_loss

    FROM trips t

    LEFT JOIN farms fa
      ON fa.id = t.farm_id

    LEFT JOIN farmers f
      ON f.id = fa.farmer_id
      AND f.company_id = t.company_id

    LEFT JOIN users u
      ON u.id = t.driver_id

    LEFT JOIN (
      SELECT
        trip_id,
        SUM(COALESCE(total_amount, 0)) AS total_sales,
        SUM(COALESCE(cash_amount, 0)) AS cash_received,
        SUM(COALESCE(upi_amount, 0)) AS upi_received,
        SUM(
          COALESCE(total_amount, 0)
          - COALESCE(cash_amount, 0)
          - COALESCE(upi_amount, 0)
        ) AS pending_amount,
        SUM(COALESCE(weight, 0)) AS total_weight
      FROM sales
      GROUP BY trip_id
    ) s ON s.trip_id = t.id

    LEFT JOIN (
      SELECT
        trip_id,
        SUM(COALESCE(diesel_expense, 0)) AS diesel_expense,
        SUM(COALESCE(driver_expense, 0)) AS driver_expense,
        SUM(COALESCE(other_expense, 0)) AS other_expense,
        MAX(COALESCE(purchase_rate_per_kg, 0))
          AS purchase_rate_per_kg,
        MAX(created_at) AS expense_created_at
      FROM expenses
      GROUP BY trip_id
    ) e ON e.trip_id = t.id

    WHERE t.company_id = $1
      AND ($2::date IS NULL OR t.trip_date >= $2)
      AND ($3::date IS NULL OR t.trip_date <= $3)
      AND ($4::int IS NULL OR f.id = $4)
      AND ($5::int IS NULL OR t.driver_id = $5)

    ORDER BY t.trip_date DESC, t.trip_time DESC
    `,
    [
      companyId,
      startDate || null,
      endDate || null,
      farmerId || null,
      driverId || null,
    ]
  );

  return result.rows;
};

exports.getTripSalesDetails = async (tripId) => {
  const result = await pool.query(
    `
    SELECT
      s.id,
      t.trip_date::date AS sale_date,
      c.name AS customer_name,
      s.cage_number,
      s.sell_type,
      s.bird_count,
      s.weight,
      s.rate,
      s.total_amount,
      s.cash_amount,
      s.upi_amount,

      (
        s.total_amount -
        (COALESCE(s.cash_amount,0) + COALESCE(s.upi_amount,0))
      ) AS pending

    FROM sales s
    JOIN customers c ON c.id = s.customer_id
    JOIN trips t ON t.id = s.trip_id
    WHERE s.trip_id = $1
    ORDER BY s.created_at DESC
    `,
    [tripId]
  );

  return result.rows;
};

// =======================================================
// CUSTOMER SALES DETAILS (LIKE TRIP SALES)
// =======================================================



exports.getCustomerSalesDetails = async (companyId, customerId) => {
  const result = await pool.query(
    `
    SELECT
      s.id,
      TO_CHAR(t.trip_date, 'YYYY-MM-DD') AS sale_date,
      c.name AS customer_name,
      t.id AS trip_id,
      f.name AS farmer_name,
      u.name AS driver_name,
      s.cage_number,
      s.sell_type,
      s.bird_count,
      s.weight,
      s.rate,
      s.total_amount,
      s.payment_mode,
      s.cash_amount,
      s.upi_amount,
      (
        COALESCE(s.total_amount, 0) -
        COALESCE(s.cash_amount, 0) -
        COALESCE(s.upi_amount, 0)
      ) AS pending
    FROM sales s
    JOIN customers c
      ON c.id = s.customer_id
    JOIN trips t
      ON t.id = s.trip_id
    LEFT JOIN farms fm
      ON fm.id = t.farm_id
    LEFT JOIN farmers f
      ON f.id = fm.farmer_id
    JOIN users u
      ON u.id = t.driver_id
    WHERE t.company_id = $1
      AND s.customer_id = $2
    ORDER BY t.trip_date DESC, s.id DESC
    `,
    [companyId, customerId]
  );

  // Get the customer's stored outstanding balance,
  // including any older outstanding amount.
  const outstandingRes = await pool.query(
    `
    SELECT
      COALESCE(outstanding, 0) AS total_outstanding
    FROM customers
    WHERE id = $1
      AND company_id = $2
    `,
    [customerId, companyId]
  );

  return {
    rows: result.rows,
    total_outstanding: Number(
      outstandingRes.rows[0]?.total_outstanding ?? 0
    ),
  };
};



/* ================= BROKERS ================= */

exports.createBroker = async (companyId, { name, number }) => {
  const brokerName = typeof name === 'string' ? name.trim() : '';
  const brokerNumber =
    number !== undefined && number !== null
      ? String(number).trim()
      : '';

  if (!brokerName) {
    throw new Error('Broker name is required');
  }

  if (!brokerNumber) {
    throw new Error('Broker mobile number is required');
  }

  // Validate 10-digit Indian mobile number
  if (!/^[6-9]\d{9}$/.test(brokerNumber)) {
    throw new Error('Enter a valid 10-digit mobile number');
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Check whether this mobile number already has a login account
    const existingUser = await client.query(
      'SELECT id FROM users WHERE mobile = $1',
      [brokerNumber]
    );

    if (existingUser.rows.length > 0) {
      throw new Error('Mobile number already exists');
    }

    // Check duplicate broker number within this company
    const existingBroker = await client.query(
      `SELECT id
       FROM brokers
       WHERE company_id = $1 AND number = $2`,
      [companyId, brokerNumber]
    );

    if (existingBroker.rows.length > 0) {
      throw new Error('Broker with this mobile number already exists');
    }

    // Create login account using the same default password as Drivers
    const hash = await bcrypt.hash('1234', 10);

    const userResult = await client.query(
      `INSERT INTO users (
         company_id,
         name,
         mobile,
         password,
         role,
         must_change_password
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, mobile, role, must_change_password`,
      [
        companyId,
        brokerName,
        brokerNumber,
        hash,
        'BROKER',
        true,
      ]
    );

    const user = userResult.rows[0];

    // Create broker profile linked to the login account
    const brokerResult = await client.query(
      `INSERT INTO brokers (
         company_id,
         user_id,
         name,
         number
       )
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [
        companyId,
        user.id,
        brokerName,
        brokerNumber,
      ]
    );

    await client.query('COMMIT');

    return {
      message: 'Broker and login account created successfully',
      broker: brokerResult.rows[0],
      user: {
        id: user.id,
        name: user.name,
        mobile: user.mobile,
        role: user.role,
        must_change_password: user.must_change_password,
      },
    };
  } catch (error) {
    await client.query('ROLLBACK');

    // Convert concurrent duplicate-mobile violations to a useful message
    if (error.code === '23505') {
      throw new Error('Mobile number already exists');
    }

    throw error;
  } finally {
    client.release();
  }
};

exports.getBrokers = async (companyId) => {
  const result = await pool.query(
    `
      SELECT
        id,
        company_id,
        name,
        number,
        created_at,
        updated_at
      FROM brokers
      WHERE company_id = $1
      ORDER BY created_at DESC, id DESC
    `,
    [companyId]
  );

  return result.rows;
};


exports.updateBroker = async (companyId, brokerId, data) => {
  const { name, number } = data;

  if (name === undefined && number === undefined) {
    throw new Error('Nothing to update');
  }

  let brokerName = null;
  let brokerNumber = null;

  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error('Broker name cannot be empty');
    }

    brokerName = name.trim();
  }

  if (number !== undefined) {
    if (number === null || !String(number).trim()) {
      throw new Error('Broker number cannot be empty');
    }

    brokerNumber = String(number).trim();
  }

  const result = await pool.query(
    `
      UPDATE brokers
      SET
        name = COALESCE($1, name),
        number = COALESCE($2, number),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $3
        AND company_id = $4
      RETURNING *
    `,
    [brokerName, brokerNumber, brokerId, companyId]
  );

  if (!result.rows.length) {
    throw new Error('Broker not found');
  }

  return {
    message: 'Broker updated successfully',
    broker: result.rows[0],
  };
};


exports.deleteBroker = async (companyId, brokerId) => {
  const result = await pool.query(
    `
      DELETE FROM brokers
      WHERE id = $1
        AND company_id = $2
      RETURNING id
    `,
    [brokerId, companyId]
  );

  if (!result.rows.length) {
    throw new Error('Broker not found');
  }

  return {
    message: 'Broker deleted successfully',
  };
};


/* ========= GET BROKER TRIPS ========= */

exports.getBrokerTrips = async (companyId, userId) => {
  const result = await pool.query(
    `SELECT
      t.id,
      t.trip_date,
      t.trip_time,
      t.source_type,
      t.broker_id,

      b.name AS broker_name,
      b.number AS broker_number,

      trader.name AS trader_name,
      traderCompany.company_name AS trader_company_name,

      t.farm_name,
      t.total_birds,
      t.minimum_weight,
      t.approx_rate,
      t.supervisor_number,
      t.contact_name,
      t.contact_phone,
      t.farm_location,
      t.farm_number,
      t.on_filling_number,
      t.status,
      t.created_at

    FROM trips t

    INNER JOIN brokers b
      ON b.id = t.broker_id
     AND b.company_id = t.company_id

    LEFT JOIN users trader
      ON trader.company_id = t.company_id
     AND trader.role::text = 'TRADER'

    LEFT JOIN companies traderCompany
      ON traderCompany.id = t.company_id

    WHERE t.company_id = $1
      AND b.user_id = $2
      AND t.source_type = 'broker'

    ORDER BY t.trip_date DESC, t.trip_time DESC`,
    [companyId, userId]
  );

  return result.rows;
};


/* ========= UPDATE BROKER TRIP ========= */

/* ========= UPDATE BROKER TRIP ========= */

exports.updateBrokerTrip = async (companyId, userId, tripId, data) => {
  const fieldMap = {
    supervisor_number: 'supervisor_number',
    farm_name: 'farm_name',
    farm_location: 'farm_location',
    farm_number: 'farm_number',
    contact_name: 'contact_name',
    contact_phone: 'contact_phone',
  };

  const submittedFields = Object.keys(data || {});

  if (submittedFields.length === 0) {
    throw new Error('Nothing to update');
  }

  const invalidFields = submittedFields.filter(
    (field) => !Object.prototype.hasOwnProperty.call(fieldMap, field)
  );

  if (invalidFields.length > 0) {
    throw new Error(
      `You cannot update these fields: ${invalidFields.join(', ')}`
    );
  }

  const brokerResult = await pool.query(
    `SELECT t.id, t.status
     FROM trips t
     INNER JOIN brokers b
       ON b.id = t.broker_id
      AND b.company_id = t.company_id
     WHERE t.id = $1
       AND t.company_id = $2
       AND b.user_id = $3
       AND t.source_type = 'broker'
     FOR UPDATE OF t`,
    [tripId, companyId, userId]
  );

  if (!brokerResult.rows.length) {
    throw new Error('Trip not found or not assigned to you');
  }

  if (brokerResult.rows[0].status === 'CLOSED') {
    throw new Error('Cannot update a closed trip');
  }

  const updates = new Map();

  for (const field of submittedFields) {
    const rawValue = data[field];

    const value =
      rawValue === null || rawValue === undefined
        ? null
        : String(rawValue).trim();

    const column = fieldMap[field];

    if (updates.has(column)) {
      throw new Error(
        `Please submit only one field for ${column.replaceAll('_', ' ')}`
      );
    }

    // Required broker fields
    if (
      ['farm_name', 'farm_location', 'farm_number'].includes(column) &&
      !value
    ) {
      throw new Error(`${column.replaceAll('_', ' ')} is required`);
    }

    // Supervisor number is optional during partial trip updates.
    if (
      column === 'contact_phone' &&
      value &&
      !/^\d{10}$/.test(value)
    ) {
      throw new Error('Contact phone must be 10 digits');
    }

    updates.set(column, value);
  }

  const values = [];
  const assignments = [];

  for (const [column, value] of updates.entries()) {
    values.push(value);
    assignments.push(`${column} = $${values.length}`);
  }

  values.push(tripId);
  const tripIdParam = values.length;

  values.push(companyId);
  const companyIdParam = values.length;

  values.push(userId);
  const userIdParam = values.length;

  const result = await pool.query(
    `UPDATE trips t
     SET ${assignments.join(', ')}
     FROM brokers b
     WHERE t.id = $${tripIdParam}
       AND t.company_id = $${companyIdParam}
       AND t.broker_id = b.id
       AND b.company_id = t.company_id
       AND b.user_id = $${userIdParam}
       AND t.source_type = 'broker'
       AND t.status <> 'CLOSED'
     RETURNING t.*`,
    values
  );

  if (!result.rows.length) {
    throw new Error(
      'Trip not found, not assigned to you, or already closed'
    );
  }

  return {
    message: 'Broker trip updated successfully',
    trip: result.rows[0],
  };
};




exports.getTripDC = async (user, tripId) => {
  const companyId = user?.company_id ?? user?.companyId;

  if (!user || !companyId) {
    const error = new Error('User or company information is missing');
    error.statusCode = 401;
    throw error;
  }

  // 1. Fetch trip details and validate company access
  const tripRes = await pool.query(
    `
    SELECT
      t.id,
      t.company_id,
      t.status,
      t.trip_date,
      t.trip_time,

      c.company_name AS trader_name,
      trader.mobile AS trader_number,

      f.name AS farmer_name,
      f.mobile AS farmer_number,
      COALESCE(t.farm_location, fa.location) AS farm_location,

      driver.name AS driver_name,
      driver.mobile AS driver_number

    FROM trips t

    JOIN companies c
      ON c.id = t.company_id

    JOIN users trader
      ON trader.id = c.owner_user_id

    LEFT JOIN farms fa
      ON fa.id = t.farm_id

    LEFT JOIN farmers f
      ON f.id = fa.farmer_id
     AND f.company_id = t.company_id

    LEFT JOIN users driver
      ON driver.id = t.driver_id
     AND driver.company_id = t.company_id

    WHERE t.id = $1
      AND t.company_id = $2
    `,
    [tripId, companyId]
  );

  if (!tripRes.rows.length) {
    const error = new Error('Trip not found or not authorized');
    error.statusCode = 404;
    throw error;
  }

  const trip = tripRes.rows[0];

  if (trip.status !== 'CLOSED') {
    const error = new Error(
      'Delivery Challan is available only for closed trips'
    );
    error.statusCode = 400;
    throw error;
  }

  // 2. Fetch trip-level purchase rate
  const expenseRes = await pool.query(
    `
    SELECT purchase_rate_per_kg
    FROM expenses
    WHERE trip_id = $1
    ORDER BY created_at ASC, id ASC
    LIMIT 1
    `,
    [tripId]
  );

  const purchaseRatePerKg = Number(
    expenseRes.rows[0]?.purchase_rate_per_kg ?? 0
  );

  // 3. Fetch cage totals and weak bird / mortality details
  const result = await pool.query(
    `
    WITH remaining_stock AS (
      SELECT
        tc.id AS trip_cage_id,
        tc.cage_number,
        COALESCE(SUM(tce.bird_count), 0) AS remaining_birds,
        COALESCE(SUM(tce.weight), 0) AS remaining_weight
      FROM trip_cages tc
      LEFT JOIN trip_cage_entries tce
        ON tce.trip_cage_id = tc.id
      WHERE tc.trip_id = $1
      GROUP BY tc.id, tc.cage_number
    ),

    sold_stock AS (
      SELECT
        s.cage_number,
        COALESCE(SUM(s.bird_count), 0) AS sold_birds,
        COALESCE(SUM(s.weight), 0) AS sold_weight
      FROM sales s
      WHERE s.trip_id = $1
        AND UPPER(COALESCE(s.sell_type, '')) <> 'PAYMENT'
      GROUP BY s.cage_number
    ),

    removal_summary AS (
      SELECT
        r.trip_cage_id,

        COALESCE(SUM(r.bird_count), 0)::int
          AS replacement_count,

        COALESCE(
          SUM(r.bird_count) FILTER (
            WHERE UPPER(r.reason) = 'WEAK'
          ),
          0
        )::int AS weak_birds_removed,

        COALESCE(
          SUM(r.bird_count) FILTER (
            WHERE UPPER(r.reason) = 'MORTALITY'
          ),
          0
        )::int AS mortality_birds_removed

      FROM trip_cage_weak_bird_removals r
      WHERE r.trip_id = $1
      GROUP BY r.trip_cage_id
    )

    SELECT
      rs.cage_number,

      (
        rs.remaining_birds + COALESCE(ss.sold_birds, 0)
      )::int AS total_birds,

      (
        rs.remaining_weight + COALESCE(ss.sold_weight, 0)
      )::numeric AS total_weight,

      COALESCE(rm.replacement_count, 0)::int
        AS replacement_count,

      COALESCE(rm.weak_birds_removed, 0)::int
        AS weak_birds_removed,

      COALESCE(rm.mortality_birds_removed, 0)::int
        AS mortality_birds_removed

    FROM remaining_stock rs

    LEFT JOIN sold_stock ss
      ON ss.cage_number::text = rs.cage_number::text

    LEFT JOIN removal_summary rm
      ON rm.trip_cage_id = rs.trip_cage_id

    ORDER BY rs.cage_number ASC
    `,
    [tripId]
  );

  // 4. Format cage data
  const cages = result.rows.map((row) => ({
    cage_number: row.cage_number,
    total_birds: Number(row.total_birds || 0),
    total_weight: Number(row.total_weight || 0),

    replacement_count: Number(row.replacement_count || 0),
    weak_birds_removed: Number(row.weak_birds_removed || 0),
    mortality_birds_removed: Number(row.mortality_birds_removed || 0),
  }));

  // 5. Calculate trip totals
  const totalCages = cages.length;

  const totalBirds = cages.reduce(
    (sum, cage) => sum + cage.total_birds,
    0
  );

  const totalWeight = Number(
    cages.reduce(
      (sum, cage) => sum + cage.total_weight,
      0
    ).toFixed(2)
  );

  const cageXCount = cages.reduce(
    (sum, cage) => sum + cage.replacement_count,
    0
  );

  const totalWeakBirdsRemoved = cages.reduce(
    (sum, cage) => sum + cage.weak_birds_removed,
    0
  );

  const totalMortalityBirdsRemoved = cages.reduce(
    (sum, cage) => sum + cage.mortality_birds_removed,
    0
  );

  // 6. Calculate purchase cost
  const totalPurchaseCost = Number(
    (totalWeight * purchaseRatePerKg).toFixed(2)
  );

  // 7. Return DC data
  return {
    trip_id: Number(trip.id),
    company_id: Number(trip.company_id),
    status: trip.status,

    trip_date: trip.trip_date,
    trip_time: trip.trip_time,

    trader_name: trip.trader_name || '',
    trader_number: trip.trader_number || '',

    farmer_name: trip.farmer_name || '',
    farmer_number: trip.farmer_number || '',
    farm_location: trip.farm_location || '',

    driver_name: trip.driver_name || '',
    driver_number: trip.driver_number || '',

    total_cages: totalCages,
    total_birds: totalBirds,
    total_weight: totalWeight,

    cage_x_count: cageXCount,
    total_weak_birds_removed: totalWeakBirdsRemoved,
    total_mortality_birds_removed: totalMortalityBirdsRemoved,

    purchase_rate_per_kg: purchaseRatePerKg,
    total_purchase_cost: totalPurchaseCost,

    cages,
  };
};


module.exports = exports;