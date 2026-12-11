const pool = require('../../config/db');

/* ======================
   1️⃣ VIEW ASSIGNED TRIPS
====================== */
exports.getAssignedTrips = async (user) => {
  const res = await pool.query(
    `
    SELECT
      t.id,
      t.company_id,

      -- Source Info
      t.source_type,
      t.source_driver_id,
      sourceDriver.name AS source_driver_name,
      sourceDriver.mobile AS source_driver_mobile,

      -- Farm Info
      t.farm_id,
      fa.location AS farm_location,
      fa.latitude AS farm_latitude,
      fa.longitude AS farm_longitude,

      -- Farmer Info
      f.id AS farmer_id,
      f.name AS farmer_name,
      f.mobile AS farmer_mobile,

      -- Driver Info
      t.driver_id,
      driverUser.car_id,
      assignedCar.car_number,
      assignedCar.max_capacity_cages,

      -- Lifter Info
      t.lifter_id,

      -- Trip Info
      t.total_birds,
      t.trip_time,
      t.trip_date,
      t.approx_rate,
      t.status,
      t.created_at,

      -- Trader / Company Info (FOR QR)
      c.company_name,
      u.upi_id AS trader_upi_id

    FROM trips t

    LEFT JOIN farms fa
      ON fa.id = t.farm_id

    LEFT JOIN farmers f
      ON f.id = fa.farmer_id

    LEFT JOIN users sourceDriver
      ON sourceDriver.id = t.source_driver_id

    LEFT JOIN users driverUser
      ON driverUser.id = t.driver_id
      AND driverUser.company_id = t.company_id

    LEFT JOIN car_master assignedCar
      ON assignedCar.id = driverUser.car_id
      AND assignedCar.company_id = t.company_id

    JOIN companies c
      ON c.id = t.company_id

    JOIN users u
      ON u.id = c.owner_user_id

    WHERE (t.driver_id = $1 OR t.lifter_id = $1)
      AND t.company_id = $2
      AND t.status IN ('CREATED', 'IN_PROGRESS', 'LIFTED')

    ORDER BY t.trip_date DESC, t.trip_time DESC
    `,
    [user.userId, user.companyId]
  );

  return res.rows;
};

/* ======================
   2️⃣ LIFT TRIP
====================== */

exports.addCageEntry = async (user, tripId, cageNumber, data) => {
  const { color = 'DEFAULT', bird_count, weight } = data;

  const birds = Number(bird_count);
  const cageWeight = Number(weight);
  const selectedColor = String(color).toUpperCase();

  if (
    !Number.isInteger(birds) ||
    birds <= 0 ||
    !Number.isFinite(cageWeight) ||
    cageWeight <= 0
  ) {
    throw new Error('Valid bird count and weight are required');
  }

  const tripRes = await pool.query(
    `SELECT * FROM trips WHERE id = $1 AND company_id = $2`,
    [tripId, user.companyId]
  );

  if (!tripRes.rows.length) {
    throw new Error('Trip not found');
  }

  const trip = tripRes.rows[0];

  if (
    Number(trip.driver_id) !== Number(user.userId) &&
    Number(trip.lifter_id) !== Number(user.userId)
  ) {
    throw new Error('Not authorized for this trip');
  }

  if (trip.status === 'CLOSED' || trip.status === 'LIFTED') {
    throw new Error('Trip cannot be edited');
  }

  const cageRes = await pool.query(
    `
    INSERT INTO trip_cages (trip_id, cage_number)
    VALUES ($1, $2)
    ON CONFLICT (trip_id, cage_number)
    DO UPDATE SET cage_number = EXCLUDED.cage_number
    RETURNING id
    `,
    [tripId, cageNumber]
  );

  const tripCageId = cageRes.rows[0].id;

  // Do not overwrite a color after weak-bird removal.
  const removalRes = await pool.query(
    `
    SELECT COUNT(*)::INTEGER AS count
    FROM trip_cage_weak_bird_removals
    WHERE trip_cage_id = $1
      AND color = $2
    `,
    [tripCageId, selectedColor]
  );

  if (Number(removalRes.rows[0].count) > 0) {
    throw new Error(
      'Weak birds have already been recorded for this color. Reset the cage before editing it.'
    );
  }

  await pool.query(
    `
    INSERT INTO trip_cage_entries
      (trip_cage_id, color, bird_count, weight)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (trip_cage_id, color)
    DO UPDATE SET
      bird_count = EXCLUDED.bird_count,
      weight = EXCLUDED.weight
    `,
    [tripCageId, selectedColor, birds, cageWeight]
  );

  const totalsRes = await pool.query(
    `
    SELECT
      COALESCE(SUM(e.bird_count), 0) AS total_birds,
      COALESCE(SUM(e.weight), 0) AS total_weight
    FROM trip_cages c
    JOIN trip_cage_entries e ON e.trip_cage_id = c.id
    WHERE c.trip_id = $1
    `,
    [tripId]
  );

  const totalBirds = Number(totalsRes.rows[0].total_birds);
  const totalWeight = Number(totalsRes.rows[0].total_weight);

  await pool.query(
    `
    UPDATE trips
    SET total_birds = $1,
        total_weight = $2,
        status = CASE
          WHEN status = 'CREATED' THEN 'IN_PROGRESS'
          ELSE status
        END
    WHERE id = $3
    `,
    [totalBirds, totalWeight, tripId]
  );

  return {
    message: 'Cage entry saved',
    totalBirds,
    totalWeight,
  };
};



exports.removeWeakBirds = async (user, tripId, cageNumber, data) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const color = String(data.color || '').toUpperCase();
    const birdCount = Number(data.bird_count);
    const reason = String(data.reason || 'WEAK').toUpperCase();

    const allowedColors = ['DEFAULT', 'RED', 'BLUE', 'BLACK'];

    if (!allowedColors.includes(color)) {
      throw new Error('Please select a valid cage color');
    }

    if (!Number.isInteger(birdCount) || birdCount <= 0) {
      throw new Error('Enter a valid number of birds');
    }

    if (!['WEAK', 'MORTALITY'].includes(reason)) {
      throw new Error('Invalid removal reason');
    }

    // 1. Lock and validate trip.
    const tripRes = await client.query(
      `
      SELECT *
      FROM trips
      WHERE id = $1
        AND company_id = $2
        AND (driver_id = $3 OR lifter_id = $3)
      FOR UPDATE
      `,
      [tripId, user.companyId, user.userId]
    );

    if (!tripRes.rows.length) {
      throw new Error('Trip not found or not authorized');
    }

    const trip = tripRes.rows[0];

    if (trip.status !== 'IN_PROGRESS') {
      throw new Error(
        'Weak birds can only be recorded before completing lifting'
      );
    }

    // 2. Find and lock cage.
    const cageRes = await client.query(
      `
      SELECT id
      FROM trip_cages
      WHERE trip_id = $1
        AND cage_number = $2
      FOR UPDATE
      `,
      [tripId, cageNumber]
    );

    if (!cageRes.rows.length) {
      throw new Error('Cage not found');
    }

    const tripCageId = cageRes.rows[0].id;

    // 3. Find and lock selected color entry.
    const entryRes = await client.query(
      `
      SELECT
        id,
        bird_count,
        weight
      FROM trip_cage_entries
      WHERE trip_cage_id = $1
        AND color::text = $2
      FOR UPDATE
      `,
      [tripCageId, color]
    );

    if (!entryRes.rows.length) {
      throw new Error(`No ${color} birds found in this cage`);
    }

    const entry = entryRes.rows[0];

    const availableBirds = Number(entry.bird_count);
    const currentWeight = Number(entry.weight);

    if (availableBirds <= 0 || currentWeight <= 0) {
      throw new Error('No available inventory for this color');
    }

    if (birdCount > availableBirds) {
      throw new Error(
        `Only ${availableBirds} birds are available in ${color}`
      );
    }

    // 4. Recover original weight from earlier removal records.
    // This ensures repeated removals use the same original average.
    const previousRemovalRes = await client.query(
      `
      SELECT COALESCE(SUM(removed_weight), 0) AS removed_weight
      FROM trip_cage_weak_bird_removals
      WHERE trip_cage_id = $1
        AND color = $2
      `,
      [tripCageId, color]
    );

    const previouslyRemovedWeight = Number(
      previousRemovalRes.rows[0].removed_weight
    );

    const originalWeight =
      currentWeight + previouslyRemovedWeight;

    // 5. Calculate average weight per bird.
    const averageWeightPerBird =
      originalWeight / availableBirds;

    const removedWeight = Number(
      (averageWeightPerBird * birdCount).toFixed(3)
    );

    if (removedWeight > currentWeight + 0.001) {
      throw new Error('Invalid weight deduction');
    }

    // 6. Deduct weight only.
    // Bird count remains unchanged because replacement birds
    // are physically placed into the original cage.
    const updatedWeight = Number(
      Math.max(0, currentWeight - removedWeight).toFixed(3)
    );

    await client.query(
      `
      UPDATE trip_cage_entries
      SET weight = $1,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      `,
      [updatedWeight, entry.id]
    );

    // 7. Record removed birds in Cage X ledger.
    await client.query(
      `
      INSERT INTO trip_cage_weak_bird_removals (
        trip_id,
        trip_cage_id,
        color,
        bird_count,
        removed_weight,
        reason,
        created_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        tripId,
        tripCageId,
        color,
        birdCount,
        removedWeight,
        reason,
        user.userId,
      ]
    );

    // 8. Recalculate trip totals.
    const totalsRes = await client.query(
      `
      SELECT
        COALESCE(SUM(e.bird_count), 0) AS total_birds,
        COALESCE(SUM(e.weight), 0) AS total_weight
      FROM trip_cages c
      JOIN trip_cage_entries e
        ON e.trip_cage_id = c.id
      WHERE c.trip_id = $1
      `,
      [tripId]
    );

    const totalBirds = Number(totalsRes.rows[0].total_birds);
    const totalWeight = Number(totalsRes.rows[0].total_weight);

    await client.query(
      `
      UPDATE trips
      SET total_birds = $1,
          total_weight = $2
      WHERE id = $3
      `,
      [totalBirds, totalWeight, tripId]
    );

    // 9. Get Cage X total quantity.
    const cageXRes = await client.query(
      `
      SELECT COALESCE(SUM(bird_count), 0) AS cage_x_count
      FROM trip_cage_weak_bird_removals
      WHERE trip_id = $1
      `,
      [tripId]
    );

    await client.query('COMMIT');

    return {
      message: 'Weak birds recorded successfully',
      cageNumber: Number(cageNumber),
      color,
      removedBirds: birdCount,
      removedWeight,
      remainingBirds: availableBirds,
      remainingWeight: updatedWeight,
      totalBirds,
      totalWeight,
      cageXCount: Number(cageXRes.rows[0].cage_x_count),
      replacementCount: birdCount,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};


exports.resetCage = async (user, tripId, cageNumber) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const cageRes = await client.query(
      `
      SELECT tc.id, t.status
      FROM trip_cages tc
      JOIN trips t ON t.id = tc.trip_id
      WHERE tc.trip_id = $1
        AND tc.cage_number = $2
        AND t.company_id = $3
        AND (t.driver_id = $4 OR t.lifter_id = $4)
      FOR UPDATE OF tc, t
      `,
      [tripId, cageNumber, user.companyId, user.userId]
    );

    if (!cageRes.rows.length) {
      throw new Error('Cage not found or not authorized');
    }

    if (cageRes.rows[0].status !== 'IN_PROGRESS') {
      throw new Error('Only cages in an active lifting trip can be reset');
    }

    const tripCageId = cageRes.rows[0].id;

    await client.query(
      `
      DELETE FROM trip_cage_weak_bird_removals
      WHERE trip_cage_id = $1
      `,
      [tripCageId]
    );

    await client.query(
      `DELETE FROM trip_cage_entries WHERE trip_cage_id = $1`,
      [tripCageId]
    );

    const totalsRes = await client.query(
      `
      SELECT
        COALESCE(SUM(e.bird_count), 0) AS total_birds,
        COALESCE(SUM(e.weight), 0) AS total_weight
      FROM trip_cages c
      JOIN trip_cage_entries e ON e.trip_cage_id = c.id
      WHERE c.trip_id = $1
      `,
      [tripId]
    );

    await client.query(
      `
      UPDATE trips
      SET total_birds = $1,
          total_weight = $2
      WHERE id = $3
      `,
      [
        Number(totalsRes.rows[0].total_birds),
        Number(totalsRes.rows[0].total_weight),
        tripId,
      ]
    );

    await client.query('COMMIT');

    return { message: 'Cage reset successfully' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};


exports.completeTrip = async (user, tripId) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const tripRes = await client.query(
      `
      SELECT *
      FROM trips
      WHERE id = $1
        AND company_id = $2
        AND (driver_id = $3 OR lifter_id = $3)
      FOR UPDATE
      `,
      [tripId, user.companyId, user.userId]
    );

    if (!tripRes.rows.length) {
      throw new Error('Trip not found or not authorized');
    }

    if (tripRes.rows[0].status !== 'IN_PROGRESS') {
      throw new Error('Trip is not ready to be completed');
    }

    const totalsRes = await client.query(
      `
      SELECT
        COALESCE(SUM(e.bird_count), 0) AS total_birds,
        COALESCE(SUM(e.weight), 0) AS total_weight
      FROM trip_cage_entries e
      JOIN trip_cages c ON c.id = e.trip_cage_id
      WHERE c.trip_id = $1
      `,
      [tripId]
    );

    const totalBirds = Number(totalsRes.rows[0].total_birds);
    const totalWeight = Number(totalsRes.rows[0].total_weight);

    const cageXRes = await client.query(
      `
      SELECT COALESCE(SUM(bird_count), 0) AS cage_x_count
      FROM trip_cage_weak_bird_removals
      WHERE trip_id = $1
      `,
      [tripId]
    );

    const cageXCount = Number(cageXRes.rows[0].cage_x_count);

    await client.query(
      `
      UPDATE trips
      SET total_birds = $1,
          total_weight = $2,
          status = 'LIFTED'
      WHERE id = $3
      `,
      [totalBirds, totalWeight, tripId]
    );

    await client.query('COMMIT');

    return {
      message: 'Trip lifted successfully',
      totalBirds,
      totalWeight,
      cageXCount,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};



exports.getTripCages = async (user, tripId) => {
  const tripRes = await pool.query(
    `
    SELECT id
    FROM trips
    WHERE id = $1
      AND company_id = $2
      AND (driver_id = $3 OR lifter_id = $3)
    `,
    [tripId, user.companyId, user.userId]
  );

  if (!tripRes.rows.length) {
    throw new Error('Trip not found or not authorized');
  }

  const res = await pool.query(
    `
    SELECT
      tc.cage_number,
      tce.color,
      tce.bird_count,
      tce.weight,
      COALESCE(replacements.replacement_count, 0) AS replacement_count,
      COALESCE(cage_x.cage_x_count, 0) AS cage_x_count

    FROM trip_cages tc

    JOIN trip_cage_entries tce
      ON tce.trip_cage_id = tc.id

    LEFT JOIN (
      SELECT
        trip_cage_id,
        SUM(bird_count)::INTEGER AS replacement_count
      FROM trip_cage_weak_bird_removals
      GROUP BY trip_cage_id
    ) replacements
      ON replacements.trip_cage_id = tc.id

    LEFT JOIN (
      SELECT
        trip_id,
        SUM(bird_count)::INTEGER AS cage_x_count
      FROM trip_cage_weak_bird_removals
      GROUP BY trip_id
    ) cage_x
      ON cage_x.trip_id = tc.trip_id

    WHERE tc.trip_id = $1
    ORDER BY tc.cage_number
    `,
    [tripId]
  );

  const cageData = {};
  let cageXCount = 0;

  for (const row of res.rows) {
    const cageNo = row.cage_number;
    const color = row.color || 'DEFAULT';

    cageXCount = Number(row.cage_x_count || 0);

    if (!cageData[cageNo]) {
      cageData[cageNo] = {
        replacement_count: Number(row.replacement_count || 0),
        colors: {},
      };
    }

    cageData[cageNo].replacement_count = Math.max(
      cageData[cageNo].replacement_count,
      Number(row.replacement_count || 0)
    );

    cageData[cageNo].colors[color] = [
      {
        chickens: Number(row.bird_count || 0),
        weight: Number(row.weight || 0),
        original_chickens: null,
        original_weight: null,
      },
    ];
  }

  return {
    cageData,
    cage_x_count: cageXCount,
  };
};




exports.sellToCustomer = async (user, tripId, data) => {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const {
      customer_id,
      target_driver_id,
      sale_target_type,
      cage_numbers,
      sell_type,
      bird_count,
      weight,
      rate,
      total_amount,
      payment_mode,
      cash_amount = 0,
      upi_amount = 0,
    } = data;

    // =========================================================
    // 1. NORMALIZE AND VALIDATE INPUT
    // =========================================================

    const targetType = String(sale_target_type || '').toUpperCase();
    const saleType = String(sell_type || '').toUpperCase();
    const paymentMode = String(payment_mode || '').toUpperCase();

    const isCustomerSale = targetType === 'CUSTOMER';
    const isDriverTransfer = targetType === 'DRIVER';

    const money = (value) => Number(Number(value).toFixed(2));

    const cash = Number(cash_amount);
    const upi = Number(upi_amount);
    const requestedBirds = Number(bird_count || 0);
    const requestedWeight = Number(weight || 0);
    const saleRate = Number(rate || 0);
    const suppliedTotal = Number(total_amount || 0);

    if (!isCustomerSale && !isDriverTransfer) {
      throw new Error('Invalid sale target type');
    }

    if (!paymentMode) {
      throw new Error('Payment mode is required');
    }

    if (
      !Number.isFinite(cash) ||
      !Number.isFinite(upi) ||
      cash < 0 ||
      upi < 0
    ) {
      throw new Error(
        'Cash and UPI amounts must be valid non-negative numbers'
      );
    }

    if (
      !Number.isFinite(requestedBirds) ||
      !Number.isFinite(requestedWeight) ||
      !Number.isFinite(saleRate) ||
      !Number.isFinite(suppliedTotal) ||
      requestedBirds < 0 ||
      requestedWeight < 0 ||
      saleRate < 0 ||
      suppliedTotal < 0
    ) {
      throw new Error(
        'Invalid sale amount, bird count, weight, or rate'
      );
    }

    if (isCustomerSale && !customer_id) {
      throw new Error('Customer is required');
    }

    if (isDriverTransfer && !target_driver_id) {
      throw new Error('Target driver is required');
    }

    if (
      isDriverTransfer &&
      Number(target_driver_id) === Number(user.userId)
    ) {
      throw new Error('Cannot transfer to yourself');
    }

    const selectedCages = Array.isArray(cage_numbers)
      ? [...new Set(cage_numbers.map(String))]
      : [];

    const isPaymentOnly =
      suppliedTotal > 0 &&
      requestedBirds === 0 &&
      requestedWeight === 0 &&
      !sell_type &&
      selectedCages.length === 0;

    if (!isPaymentOnly) {
      if (selectedCages.length === 0) {
        throw new Error('Select at least one cage');
      }

      if (!['FULL', 'CUSTOM'].includes(saleType)) {
        throw new Error('Sell type must be FULL or CUSTOM');
      }

      if (saleRate <= 0) {
        throw new Error('Rate must be greater than zero');
      }

      if (
        saleType === 'CUSTOM' &&
        (requestedBirds <= 0 || requestedWeight <= 0)
      ) {
        throw new Error(
          'Custom sale requires a positive bird count and weight'
        );
      }
    }

    // =========================================================
    // 2. LOCK AND VALIDATE TRIP
    // =========================================================

    const tripRes = await client.query(
      `
        SELECT *
        FROM trips
        WHERE id = $1
          AND driver_id = $2
          AND status = 'LIFTED'
        FOR UPDATE
      `,
      [tripId, user.userId]
    );

    if (!tripRes.rows.length) {
      throw new Error('Trip not ready for selling');
    }

    const trip = tripRes.rows[0];

    // =========================================================
    // 3. LOCK CUSTOMER AND READ CREDIT SETTINGS
    //
    // outstanding:
    //   Positive = customer has pending dues.
    //   Zero     = customer balance is settled.
    //   Negative = customer has advance credit.
    //
    // No additional database column is required.
    // =========================================================

    let customer = null;
    let customerType = null;
    let customerOutstanding = 0;
    let customerCreditLimit = 0;
    let creditWarning = null;

    if (isCustomerSale) {
      const customerRes = await client.query(
        `
          SELECT
            id,
            company_id,
            name,
            customer_type,
            credit_limit,
            outstanding
          FROM customers
          WHERE id = $1
            AND company_id = $2
          FOR UPDATE
        `,
        [customer_id, trip.company_id]
      );

      if (!customerRes.rows.length) {
        throw new Error('Customer not found for this company');
      }

      customer = customerRes.rows[0];

      customerType = String(
        customer.customer_type || 'GREEN'
      ).toUpperCase();

      if (!['GREEN', 'ORANGE', 'RED'].includes(customerType)) {
        throw new Error('Invalid customer credit type');
      }

      customerOutstanding = Number(customer.outstanding || 0);
      customerCreditLimit = Number(customer.credit_limit || 0);

      // Negative outstanding is valid and represents advance credit.
      if (
        !Number.isFinite(customerOutstanding) ||
        !Number.isFinite(customerCreditLimit) ||
        customerCreditLimit < 0
      ) {
        throw new Error('Invalid customer credit settings');
      }
    }

    // =========================================================
    // 4. PAYMENT-ONLY FLOW
    //
    // Accept payments greater than outstanding.
    // Any excess reduces outstanding below zero.
    // =========================================================

    if (isPaymentOnly) {
      if (!isCustomerSale) {
        throw new Error(
          'Payment-only entries are supported for customers only'
        );
      }

      const paymentAmount = money(cash + upi);

      if (paymentAmount <= 0) {
        throw new Error('Payment amount must be greater than zero');
      }

      const updatedOutstanding = money(
        customerOutstanding - paymentAmount
      );

      // Record the entire payment, including any excess.
      await client.query(
        `
          INSERT INTO sales (
            trip_id,
            customer_id,
            target_driver_id,
            sale_target_type,
            cage_number,
            sell_type,
            bird_count,
            weight,
            rate,
            total_amount,
            payment_mode,
            cash_amount,
            upi_amount
          )
          VALUES (
            $1, $2, NULL, 'CUSTOMER', 0, 'PAYMENT',
            0, 0, 0, $3, $4, $5, $6
          )
        `,
        [
          tripId,
          customer_id,
          paymentAmount,
          paymentMode,
          cash,
          upi,
        ]
      );

      await client.query(
        `
          UPDATE customers
          SET outstanding = $1
          WHERE id = $2
            AND company_id = $3
        `,
        [
          updatedOutstanding,
          customer_id,
          trip.company_id,
        ]
      );

      await client.query('COMMIT');
      transactionStarted = false;

      return {
        message: 'Payment recorded successfully',
        payment_amount: paymentAmount,
        outstanding: updatedOutstanding,
        advance_credit: money(Math.max(0, -updatedOutstanding)),
      };
    }

    // =========================================================
    // 5. FETCH SELECTED CAGES AND LOCK INVENTORY
    // =========================================================

    const cageData = [];

    for (const cageNumber of selectedCages) {
      const cageRes = await client.query(
        `
          SELECT
            c.id AS trip_cage_id,
            c.cage_number,
            e.id AS entry_id,
            e.bird_count,
            e.weight
          FROM trip_cages c
          JOIN trip_cage_entries e
            ON e.trip_cage_id = c.id
          WHERE c.trip_id = $1
            AND c.cage_number = $2
          ORDER BY e.id
          FOR UPDATE OF c, e
        `,
        [tripId, cageNumber]
      );

      if (!cageRes.rows.length) {
        throw new Error(`Cage ${cageNumber} not found`);
      }

      cageData.push(...cageRes.rows);
    }

    // =========================================================
    // 6. VALIDATE INVENTORY AND BUILD SALE BREAKDOWN
    // =========================================================

    const totalAvailableBirds = cageData.reduce(
      (sum, row) => sum + Number(row.bird_count || 0),
      0
    );

    const totalAvailableWeight = cageData.reduce(
      (sum, row) => sum + Number(row.weight || 0),
      0
    );

    if (
      cageData.some(
        (row) =>
          !Number.isFinite(Number(row.bird_count)) ||
          !Number.isFinite(Number(row.weight)) ||
          Number(row.bird_count) < 0 ||
          Number(row.weight) < 0
      )
    ) {
      throw new Error('Invalid cage inventory detected');
    }

    if (
      saleType === 'CUSTOM' &&
      requestedBirds > totalAvailableBirds
    ) {
      throw new Error('Not enough birds available');
    }

    if (
      saleType === 'CUSTOM' &&
      requestedWeight > totalAvailableWeight
    ) {
      throw new Error(
        'Not enough weight available in the selected cages'
      );
    }

    const avgWeightPerBird =
      saleType === 'CUSTOM'
        ? requestedWeight / requestedBirds
        : 0;

    let birdsRemaining = requestedBirds;
    let weightRemaining = requestedWeight;
    let actualSaleAmount = 0;

    const plannedSales = [];

    for (const row of cageData) {
      let birdsToSell = 0;
      let weightToSell = 0;

      if (saleType === 'FULL') {
        birdsToSell = Number(row.bird_count);
        weightToSell = Number(row.weight);
      } else {
        if (birdsRemaining <= 0) break;

        birdsToSell = Math.min(
          Number(row.bird_count),
          birdsRemaining
        );

        if (birdsToSell <= 0) continue;

        if (birdsToSell === birdsRemaining) {
          weightToSell = money(weightRemaining);
        } else {
          weightToSell = money(
            birdsToSell * avgWeightPerBird
          );
        }

        weightToSell = Math.min(
          weightToSell,
          Number(row.weight),
          weightRemaining
        );

        birdsRemaining -= birdsToSell;
        weightRemaining = money(
          weightRemaining - weightToSell
        );
      }

      if (birdsToSell <= 0) continue;

      if (
        weightToSell < 0 ||
        weightToSell > Number(row.weight) + 0.001
      ) {
        throw new Error(
          `Invalid weight allocation for cage ${row.cage_number}`
        );
      }

      const amountToSell = money(weightToSell * saleRate);

      actualSaleAmount = money(
        actualSaleAmount + amountToSell
      );

      plannedSales.push({
        row,
        birdsToSell,
        weightToSell,
        amountToSell,
      });
    }

    if (!plannedSales.length || actualSaleAmount <= 0) {
      throw new Error('Sale amount must be greater than zero');
    }

    if (saleType === 'CUSTOM' && birdsRemaining > 0) {
      throw new Error('Could not allocate all requested birds');
    }

    if (
      saleType === 'CUSTOM' &&
      Math.abs(weightRemaining) > 0.02
    ) {
      throw new Error('Could not allocate the requested weight');
    }

    // =========================================================
    // 7. CALCULATE PAYMENT AND NEW OUTSTANDING
    //
    // Customer:
    //   new outstanding = old outstanding + sale - payment
    //
    // Driver transfer:
    //   Payment cannot exceed the calculated sale amount.
    // =========================================================

    const paymentReceived = money(cash + upi);

    if (
      isDriverTransfer &&
      paymentReceived > actualSaleAmount + 0.001
    ) {
      throw new Error(
        'Payment cannot exceed the calculated sale amount'
      );
    }

    const newOutstanding = isCustomerSale
      ? money(
          customerOutstanding +
          actualSaleAmount -
          paymentReceived
        )
      : null;

    // =========================================================
    // 8. ENFORCE CUSTOMER CREDIT RULES
    // =========================================================

    // Existing advance credit can cover a current sale.
    const existingAdvanceCredit = isCustomerSale
      ? Math.max(0, -customerOutstanding)
      : 0;

    const availableForCurrentSale = money(
      paymentReceived + existingAdvanceCredit
    );

    // RED: Current sale must be fully covered by payment
    // and any existing customer advance credit.
    if (
      isCustomerSale &&
      customerType === 'RED' &&
      availableForCurrentSale + 0.001 < actualSaleAmount
    ) {
      throw new Error(
        'RED customer: full payment is required before completing the sale'
      );
    }

    // ORANGE:
    // - Zero credit limit: current sale must be fully covered.
    // - Positive credit limit: final outstanding cannot exceed limit.
    if (
      isCustomerSale &&
      customerType === 'ORANGE'
    ) {
      if (
        customerCreditLimit === 0 &&
        availableForCurrentSale + 0.001 < actualSaleAmount
      ) {
        throw new Error(
          'ORANGE customer: full payment is required because the credit limit is zero'
        );
      }

      if (
        customerCreditLimit > 0 &&
        newOutstanding > customerCreditLimit
      ) {
        throw new Error(
          `Credit limit exceeded. Current outstanding: ${customerOutstanding.toFixed(2)}, ` +
          `new outstanding: ${newOutstanding.toFixed(2)}, ` +
          `credit limit: ${customerCreditLimit.toFixed(2)}`
        );
      }
    }

    // GREEN: Allow sale over the limit but return a warning.
    if (
      isCustomerSale &&
      customerType === 'GREEN' &&
      customerCreditLimit > 0 &&
      newOutstanding > customerCreditLimit
    ) {
      creditWarning =
        `Warning: This GREEN customer's outstanding balance will exceed ` +
        `the credit limit of ₹${customerCreditLimit.toFixed(2)}. ` +
        `New outstanding: ₹${newOutstanding.toFixed(2)}. The sale was allowed.`;
    }

    // =========================================================
    // 9. SPLIT PAYMENT BETWEEN SALE AND EXCESS PAYMENT
    //
    // Only the portion up to the current sale amount is recorded
    // against the cage sale rows.
    //
    // Any excess is recorded as a separate PAYMENT row.
    // This prevents sale-row payments from exceeding sale value.
    // =========================================================

    const paymentAppliedToSale = money(
      Math.min(paymentReceived, actualSaleAmount)
    );

    let saleCashTotal = 0;
    let saleUpiTotal = 0;

    if (paymentReceived > 0 && paymentAppliedToSale > 0) {
      saleCashTotal = money(
        paymentAppliedToSale * (cash / paymentReceived)
      );

      saleCashTotal = Math.min(saleCashTotal, cash);

      saleUpiTotal = money(
        paymentAppliedToSale - saleCashTotal
      );

      if (saleUpiTotal > upi) {
        saleUpiTotal = upi;
        saleCashTotal = money(
          paymentAppliedToSale - saleUpiTotal
        );
      }

      // Correct any rounding remainder without exceeding
      // the actual cash or UPI received.
      let remainder = money(
        paymentAppliedToSale - saleCashTotal - saleUpiTotal
      );

      if (remainder > 0) {
        const additionalCash = Math.min(
          remainder,
          money(cash - saleCashTotal)
        );

        saleCashTotal = money(
          saleCashTotal + additionalCash
        );

        remainder = money(remainder - additionalCash);

        if (remainder > 0) {
          const additionalUpi = Math.min(
            remainder,
            money(upi - saleUpiTotal)
          );

          saleUpiTotal = money(
            saleUpiTotal + additionalUpi
          );
        }
      }
    }

    const extraCash = money(cash - saleCashTotal);
    const extraUpi = money(upi - saleUpiTotal);
    const extraPayment = money(extraCash + extraUpi);

    // =========================================================
    // 10. ALLOCATE SALE PAYMENT ACROSS CAGES
    // =========================================================

    let allocatedCash = 0;
    let allocatedUpi = 0;

    for (let i = 0; i < plannedSales.length; i += 1) {
      const sale = plannedSales[i];
      const isLast = i === plannedSales.length - 1;

      let saleCash = 0;
      let saleUpi = 0;

      if (isLast) {
        saleCash = money(saleCashTotal - allocatedCash);
        saleUpi = money(saleUpiTotal - allocatedUpi);
      } else {
        const proportion =
          sale.amountToSell / actualSaleAmount;

        saleCash = money(saleCashTotal * proportion);
        saleUpi = money(saleUpiTotal * proportion);

        allocatedCash = money(allocatedCash + saleCash);
        allocatedUpi = money(allocatedUpi + saleUpi);
      }

      sale.cashAmount = saleCash;
      sale.upiAmount = saleUpi;
    }

    // =========================================================
    // 11. INSERT SALE ROWS AND DEDUCT STOCK
    // =========================================================

    for (const sale of plannedSales) {
      const {
        row,
        birdsToSell,
        weightToSell,
        amountToSell,
      } = sale;

      await client.query(
  `
    INSERT INTO sales (
      trip_id,
      customer_id,
      target_driver_id,
      sale_target_type,
      cage_number,
      sell_type,
      bird_count,
      weight,
      rate,
      total_amount,

      -- Original sale details for audit
      original_rate,
      original_total_amount,

      -- Manager verification
      verification_status,

      payment_mode,
      cash_amount,
      upi_amount
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10,
      $11, $12, $13,
      $14, $15, $16
    )
  `,
  [
    tripId,
    isCustomerSale ? customer_id : null,
    isDriverTransfer ? target_driver_id : null,
    targetType,
    row.cage_number,
    saleType,
    birdsToSell,
    weightToSell,
    saleRate,
    amountToSell,

    // Preserve original values
    saleRate,
    amountToSell,

    // Every new actual sale requires verification
    'PENDING',

    paymentMode,
    sale.cashAmount,
    sale.upiAmount,
  ]
);

      const stockUpdate = await client.query(
        `
          UPDATE trip_cage_entries
          SET
            bird_count = bird_count - $1,
            weight = GREATEST(0, weight - $2)
          WHERE id = $3
            AND bird_count >= $1
            AND weight >= $2
        `,
        [
          birdsToSell,
          weightToSell,
          row.entry_id,
        ]
      );

      if (stockUpdate.rowCount !== 1) {
        throw new Error(
          `Inventory changed while processing cage ${row.cage_number}. Please retry.`
        );
      }
    }

    // =========================================================
    // 12. RECORD EXCESS PAYMENT
    //
    // Example:
    // Sale = ₹22,202.40
    // Payment = ₹23,000
    // Sale rows receive ₹22,202.40.
    // A separate PAYMENT row records ₹797.60.
    //
    // The customer's outstanding is still calculated using
    // the full payment, so old dues are cleared first and any
    // remainder becomes negative outstanding (advance credit).
    // =========================================================

    if (isCustomerSale && extraPayment > 0) {
      await client.query(
        `
          INSERT INTO sales (
            trip_id,
            customer_id,
            target_driver_id,
            sale_target_type,
            cage_number,
            sell_type,
            bird_count,
            weight,
            rate,
            total_amount,
            payment_mode,
            cash_amount,
            upi_amount
          )
          VALUES (
            $1, $2, NULL, 'CUSTOMER', 0, 'PAYMENT',
            0, 0, 0, $3, $4, $5, $6
          )
        `,
        [
          tripId,
          customer_id,
          extraPayment,
          paymentMode,
          extraCash,
          extraUpi,
        ]
      );
    }

    // =========================================================
    // 13. UPDATE CUSTOMER OUTSTANDING
    // =========================================================

    if (isCustomerSale) {
      await client.query(
        `
          UPDATE customers
          SET outstanding = $1
          WHERE id = $2
            AND company_id = $3
        `,
        [
          newOutstanding,
          customer_id,
          trip.company_id,
        ]
      );
    }

    // =========================================================
    // 14. COMMIT
    // =========================================================

    await client.query('COMMIT');
    transactionStarted = false;

    return {
      message: isDriverTransfer
        ? 'Driver transfer recorded successfully'
        : 'Sale recorded successfully',

      sale_amount: actualSaleAmount,
      payment_received: paymentReceived,
      payment_applied_to_sale: paymentAppliedToSale,

      extra_payment: isCustomerSale
        ? extraPayment
        : 0,

      outstanding: isCustomerSale
        ? newOutstanding
        : undefined,

      advance_credit: isCustomerSale
        ? money(Math.max(0, -newOutstanding))
        : undefined,

      credit_warning: creditWarning,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error(
          'Transaction rollback failed:',
          rollbackError
        );
      }
    }

    throw error;
  } finally {
    client.release();
  }
};
