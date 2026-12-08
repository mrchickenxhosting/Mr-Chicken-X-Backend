const traderService = require('./trader.service');

/* ========= MANAGERS ========= */

exports.createManager = async (req, res) => {
  try {
    res.status(201).json(
      await traderService.createUser(req.user.companyId, req.body, 'MANAGER')
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.getManagers = async (req, res) => {
  try {
    res.json(await traderService.getUsers(req.user.companyId, 'MANAGER'));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateManagerStatus = async (req, res) => {
  try {
    res.json(
      await traderService.updateUserStatus(
        req.user.companyId,
        req.params.id,
        req.body.status,
        'MANAGER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateManager = async (req, res) => {
  try {
    res.json(
      await traderService.updateUser(
        req.user.companyId,
        req.params.id,
        req.body,
        'MANAGER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.deleteManager = async (req, res) => {
  try {
    res.json(
      await traderService.deleteUser(
        req.user.companyId,
        req.params.id,
        'MANAGER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

/* ========= DRIVERS ========= */

exports.createDriver = async (req, res) => {
  try {
    res.status(201).json(
      await traderService.createUser(req.user.companyId, req.body, 'DRIVER')
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.getDrivers = async (req, res) => {
  try {
    res.json(await traderService.getUsers(req.user.companyId, 'DRIVER'));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateDriverStatus = async (req, res) => {
  try {
    res.json(
      await traderService.updateUserStatus(
        req.user.companyId,
        req.params.id,
        req.body.status,
        'DRIVER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateDrivers = async (req, res) => {
  try {
    res.json(
      await traderService.updateUser(
        req.user.companyId,
        req.params.id,
        req.body,
        'DRIVER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.deleteDrivers = async (req, res) => {
  try {
    res.json(
      await traderService.deleteUser(
        req.user.companyId,
        req.params.id,
        'DRIVER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

/* ========= CARS ========= */

exports.createCar = async (req, res) => {
  try {
    const result = await traderService.createCar(
      req.user.companyId,
      req.body,
      req.file
    );

    return res.status(201).json(result);
  } catch (e) {
    // Remove uploaded file if service fails.
    if (req.file) {
      const fs = require('fs');
      const path = require('path');

      const filePath = path.join(
        process.cwd(),
        'uploads/car-rc',
        req.file.filename
      );

      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    return res.status(400).json({ message: e.message });
  }
};
exports.getCars = async (req, res) => {
  try {
    res.json(await traderService.getCars(req.user.companyId));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateCarStatus = async (req, res) => {
  try {
    res.json(
      await traderService.updateCarStatus(
        req.user.companyId,
        req.params.id,
        req.body.status
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateCars = async (req, res) => {
  try {
    const result = await traderService.updateCar(
      req.user.companyId,
      req.params.id,
      req.body,
      req.file
    );

    return res.json(result);
  } catch (e) {
    // Remove newly uploaded file if update fails.
    if (req.file) {
      const fs = require('fs');
      const path = require('path');

      const filePath = path.join(
        process.cwd(),
        'uploads/car-rc',
        req.file.filename
      );

      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    return res.status(400).json({ message: e.message });
  }
};

exports.deleteCars = async (req, res) => {
  try {
    res.json(
      await traderService.deleteCar(req.user.companyId, req.params.id)
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

/* ========= LIFTERS ========= */

exports.createLifter = async (req, res) => {
  try {
    res.status(201).json(
      await traderService.createUser(req.user.companyId, req.body, 'LIFTER')
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.getLifters = async (req, res) => {
  try {
    res.json(await traderService.getUsers(req.user.companyId, 'LIFTER'));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateLifterStatus = async (req, res) => {
  try {
    res.json(
      await traderService.updateUserStatus(
        req.user.companyId,
        req.params.id,
        req.body.status,
        'LIFTER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateLifters = async (req, res) => {
  try {
    res.json(
      await traderService.updateUser(
        req.user.companyId,
        req.params.id,
        req.body,
        'LIFTER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.deleteLifters = async (req, res) => {
  try {
    res.json(
      await traderService.deleteUser(
        req.user.companyId,
        req.params.id,
        'LIFTER'
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

/* ========= FARMERS ========= */

exports.createFarmer = async (req, res) => {
  try {
    res.status(201).json(
      await traderService.createFarmer(req.user.companyId, req.body)
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.getFarmers = async (req, res) => {
  try {
    res.json(await traderService.getFarmers(req.user.companyId));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateFarmer = async (req, res) => {
  try {
    res.json(
      await traderService.updateFarmer(
        req.user.companyId,
        req.params.id,
        req.body
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateFarmLocation = async (req, res) => {
  try {
    const result = await traderService.updateFarmLocation(
      req.user.companyId,
      req.params.id,
      req.body
    );

    res.json(result);
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateFarmerStatus = async (req, res) => {
  try {
    res.json(
      await traderService.updateFarmerStatus(
        req.user.companyId,
        req.params.id,
        req.body.status
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.deleteFarmer = async (req, res) => {
  try {
    res.json(
      await traderService.deleteFarmer(req.user.companyId, req.params.id)
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

/* ========= CUSTOMERS ========= */

exports.createCustomer = async (req, res) => {
  try {
    res.status(201).json(
      await traderService.createCustomer(req.user.companyId, req.body)
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.getCustomers = async (req, res) => {
  try {
    res.json(await traderService.getCustomers(req.user.companyId));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateCustomer = async (req, res) => {
  try {
    res.json(
      await traderService.updateCustomer(
        req.user.companyId,
        req.params.id,
        req.body
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.updateCustomerStatus = async (req, res) => {
  try {
    res.json(
      await traderService.updateCustomerStatus(
        req.user.companyId,
        req.params.id,
        req.body.status
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.deleteCustomer = async (req, res) => {
  try {
    res.json(
      await traderService.deleteCustomer(req.user.companyId, req.params.id)
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

/* ========= OUTSTANDING ========= */

exports.getCustomerOutstanding = async (req, res) => {
  try {
    res.json(
      await traderService.getCustomerOutstanding(
        req.user.companyId,
        req.params.id
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.getAllCustomersOutstanding = async (req, res) => {
  try {
    const data = await traderService.getAllCustomersOutstanding(
      req.user.companyId
    );

    res.json(data);
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

/* ================= TRIPS (ORDERS) ================= */

exports.createTrip = async (req, res) => {
  try {
    const {
      source_type,
      source_driver_id,
      farm_id,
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
    } = req.body;

    const trip = await traderService.createTrip(req.user.companyId, {
      source_type,
      source_driver_id,
      farm_id,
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
    });

    return res.status(201).json(trip);
  } catch (error) {
    return res.status(400).json({
      message: error.message || 'Failed to create trip',
    });
  }
};

exports.getTrips = async (req, res) => {
  try {
    const trips = await traderService.getTrips(req.user.companyId);
    return res.json(trips);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
};

exports.updateTrip = async (req, res) => {
  try {
    const trip = await traderService.updateTrip(
      req.user.companyId,
      req.params.id,
      req.body
    );

    return res.json(trip);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
};

exports.deleteTrip = async (req, res) => {
  try {
    const result = await traderService.deleteTrip(
      req.user.companyId,
      req.params.id
    );

    return res.json(result);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
};

/* ========= SALES (MANAGER VIEW) ========= */

exports.getTripSales = async (req, res) => {
  try {
    res.json(
      await traderService.getTripSales(req.user.companyId, req.params.tripId)
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};


exports.verifyTripSale = async (req, res) => {
  try {
    const result = await traderService.verifyTripSale(
      req.user.companyId,
      req.params.tripId,
      req.params.saleId,
      req.body,
      req.user.userId
    );

    return res.json(result);
  } catch (error) {
    console.error('Verify Trip Sale Error:', error);

    return res.status(error.statusCode || 400).json({
      message: error.message || 'Failed to verify sale',
    });
  }
};


/* ========= DAY CLOSE ========= */

exports.closeDay = async (req, res) => {
  try {
    res.json(
      await traderService.closeDay(
        req.user.companyId,
        req.params.tripId,
        req.body
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.getTripExpenses = async (req, res) => {
  try {
    res.json(
      await traderService.getTripExpenses(
        req.user.companyId,
        req.params.tripId
      )
    );
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

/* ========= DASHBOARD ========= */

exports.getDashboard = async (req, res) => {
  try {
    res.json(await traderService.getDashboard(req.user.companyId));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};

exports.creditCustomer = async (req, res) => {
  try {
    const customerId = req.params.id;
    const amount = Number(req.body.amount);

    if (!amount || amount <= 0) {
      return res.status(400).json({ message: 'Invalid credit amount' });
    }

    const result = await traderService.creditCustomer(
      req.user.companyId,
      customerId,
      amount
    );

    res.json(result);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

/* ========= REPORTS ========= */

exports.getReport = async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      customerId,
      farmerId,
      driverId,
      groupBy,
    } = req.body;

    const report = await traderService.getSalesReport(
      req.user.companyId,
      {
        startDate,
        endDate,
        customerId,
        farmerId,
        driverId,
        groupBy,
      }
    );

    res.json(report);
  } catch (err) {
    console.error(err);
    res.status(400).json({
      message: err.message || 'Failed to load report',
    });
  }
};

exports.getTripReport = async (req, res) => {
  try {
    const companyId = req.user.companyId;
    const filters = req.body;

    const data = await traderService.getTripReport(companyId, filters);

    res.json({
      success: true,
      count: data.length,
      rows: data,
    });
  } catch (error) {
    console.error('Trip Report Error:', error);

    res.status(500).json({
      success: false,
      message: error.message || 'Failed to load trip report',
    });
  }
};

/* ========= SINGLE TRIP SALES DETAILS ========= */

exports.getTripSalesDetails = async (req, res) => {
  try {
    const { tripId } = req.params;

    if (!tripId) {
      return res.status(400).json({
        message: 'Trip ID is required',
      });
    }

    const rows = await traderService.getTripSalesDetails(tripId);

    res.json({
      success: true,
      count: rows.length,
      rows,
    });
  } catch (error) {
    console.error('Trip Details Error:', error);

    res.status(500).json({
      success: false,
      message: error.message || 'Failed to load trip sales',
    });
  }
};

/* ========= CUSTOMER SALES DETAILS (DETAILED) ========= */

exports.getCustomerSalesDetails = async (req, res) => {
  try {
    const companyId = req.user.companyId;
    const { customerId } = req.params;

    if (!customerId) {
      return res.status(400).json({
        message: 'Customer ID is required',
      });
    }

    const rows = await traderService.getCustomerSalesDetails(
      companyId,
      customerId
    );

    res.json({
      success: true,
      count: rows.length,
      rows,
    });
  } catch (error) {
    console.error('Customer Sales Error:', error);

    res.status(500).json({
      message: error.message || 'Failed to load customer sales',
    });
  }
};

/* ================= BROKERS ================= */

exports.createBroker = async (req, res) => {
  try {
    const broker = await traderService.createBroker(
      req.user.companyId,
      req.body
    );

    res.status(201).json(broker);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.getBrokers = async (req, res) => {
  try {
    const brokers = await traderService.getBrokers(req.user.companyId);
    res.json(brokers);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateBroker = async (req, res) => {
  try {
    const broker = await traderService.updateBroker(
      req.user.companyId,
      req.params.id,
      req.body
    );

    res.json(broker);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteBroker = async (req, res) => {
  try {
    const result = await traderService.deleteBroker(
      req.user.companyId,
      req.params.id
    );

    res.json(result);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};


/* ================= BROKER TRIPS ================= */

exports.getBrokerTrips = async (req, res) => {
  try {
    if (req.user.role !== 'BROKER') {
      return res.status(403).json({
        message: 'Only brokers can access assigned broker trips',
      });
    }

    const trips = await traderService.getBrokerTrips(
      req.user.companyId,
      req.user.userId
    );

    return res.json(trips);
  } catch (error) {
    return res.status(400).json({
      message: error.message || 'Failed to fetch broker trips',
    });
  }
};

exports.updateBrokerTrip = async (req, res) => {
  try {
    if (req.user.role !== 'BROKER') {
      return res.status(403).json({
        message: 'Only brokers can update broker trip details',
      });
    }

    const result = await traderService.updateBrokerTrip(
      req.user.companyId,
      req.user.userId,
      req.params.id,
      req.body
    );

    return res.json(result);
  } catch (error) {
    const status = error.message?.includes('not found') ? 404 : 400;

    return res.status(status).json({
      message: error.message || 'Failed to update broker trip',
    });
  }
};


exports.getTripDC = async (req, res) => {
  try {
    const user = req.user;

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: user not found',
      });
    }

    const dc = await traderService.getTripDC(
      user,
      req.params.tripId
    );

    return res.status(200).json({
      success: true,
      data: dc,
    });
  } catch (error) {
    console.error('Get Trip DC Error:', error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to generate Delivery Challan',
    });
  }
};