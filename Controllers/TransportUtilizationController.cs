using System.Text;
using CHTManagement.Data;
using CHTManagement.DTOs;
using CHTManagement.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CHTManagement.Controllers
{
    // The existing application has CHT-Clerk and CHT-CIO roles; both operate the downstream workflow.
    [Authorize(Roles = "CHT-Clerk,CHT-CIO")]
    [ApiController]
    [Route("api/transport-utilization")]
    public class TransportUtilizationController : ControllerBase
    {
        private const string VehicleDemandConfirmed = "Vehicle Demand Confirmed";
        private const long MaxAttachmentBytes = 10 * 1024 * 1024;
        private const long MaxRequestBytes = 22 * 1024 * 1024;
        private readonly ApplicationDbContext _context;
        private readonly IWebHostEnvironment _environment;

        public TransportUtilizationController(
            ApplicationDbContext context,
            IWebHostEnvironment environment)
        {
            _context = context;
            _environment = environment;
        }

        // GET: api/transport-utilization
        // A separate Part-II record is available for each confirmed physical vehicle.
        [HttpGet]
        public async Task<IActionResult> GetAll()
        {
            var confirmations = await _context.VehicleDemandConfirmations
                .AsNoTracking()
                .Include(x => x.Indent).ThenInclude(x => x!.Vehicle)
                .Include(x => x.Indent).ThenInclude(x => x!.WhereRequiredLocation)
                .Where(x => x.Indent != null && x.Indent.Status == VehicleDemandConfirmed)
                .OrderByDescending(x => x.ConfirmationDate)
                .ThenByDescending(x => x.VehicleDemandConfirmationId)
                .ToListAsync();

            if (confirmations.Count == 0)
                return Ok(Array.Empty<object>());

            var indentIds = confirmations.Select(x => x.IndentId).Distinct().ToList();

            var assignments = await _context.VendorAssignments
                .AsNoTracking()
                .Include(x => x.Vendor)
                .Where(x => indentIds.Contains(x.IndentId))
                .ToListAsync();

            var assignmentByIndent = assignments
                .GroupBy(x => x.IndentId)
                .ToDictionary(x => x.Key, x => x.First());

            var confirmationIds = confirmations.Select(x => x.VehicleDemandConfirmationId).ToList();
            var utilizations = await _context.TransportUtilizations
                .AsNoTracking()
                .Where(x => confirmationIds.Contains(x.VehicleDemandConfirmationId))
                .ToListAsync();

            var utilizationByConfirmation = utilizations
                .ToDictionary(x => x.VehicleDemandConfirmationId);

            var rows = confirmations.Select(vehicle =>
            {
                var indent = vehicle.Indent!;
                assignmentByIndent.TryGetValue(indent.IndentId, out var assignment);
                utilizationByConfirmation.TryGetValue(vehicle.VehicleDemandConfirmationId, out var utilization);

                var tallyFileExists = utilization != null && IsManagedAttachmentName(utilization.LoadedTallySheetReference);
                var voucherFileExists = utilization != null && IsManagedAttachmentName(utilization.RTVoucherReference);

                return new
                {
                    vehicleDemandConfirmationId = vehicle.VehicleDemandConfirmationId,
                    indentId = indent.IndentId,
                    logReference = indent.IndentId,
                    indentNumber = indent.IndentNumber,
                    unitName = indent.UnitName,
                    typeOfLoad = indent.TypeOfLoad,
                    vehicleType = indent.Vehicle?.VehicleType,
                    fromLocation = indent.WhereRequiredLocation?.LocationName,
                    destination = indent.Destination,
                    vehicleRegistrationNumber = vehicle.VehicleNumber,
                    driverName = vehicle.DriverName,
                    driverRegistrationNumber = vehicle.LicenseNumber,
                    driverMobileNumber = vehicle.MobileNumber,
                    confirmationDate = vehicle.ConfirmationDate,
                    assignedVendorCode = assignment?.Vendor?.VendorCode,
                    assignedVendorName = assignment?.Vendor?.VendorName,
                    hasTransportUtilization = utilization != null,
                    utilization = utilization == null ? null : new
                    {
                        utilization.TransportUtilizationId,
                        utilization.TransportReceivedDateTime,
                        utilization.TransportReceivedNumber,
                        utilization.JourneyFrom,
                        utilization.JourneyTo,
                        utilization.StoresPersonnelLoadedDetails,
                        hasLoadedTallySheetFile = tallyFileExists,
                        loadedTallySheetLegacyReference = tallyFileExists ? null : utilization.LoadedTallySheetReference,
                        hasRTVoucherFile = voucherFileExists,
                        rtVoucherLegacyReference = voucherFileExists ? null : utilization.RTVoucherReference,
                        utilization.TransportLeftDepotDateTime,
                        utilization.UtilizingUnitStation,
                        utilization.UtilizingOfficerRankNameDesignation,
                        utilization.UtilizingOfficerDate,
                        utilization.LoadingSupervisedBy,
                        utilization.DriverSignatureObtained,
                        utilization.CreatedBy,
                        utilization.CreatedAt,
                        utilization.UpdatedBy,
                        utilization.UpdatedAt
                    }
                };
            }).ToList();

            return Ok(rows);
        }

        // GET: api/transport-utilization/vehicle-confirmation/12
        [HttpGet("vehicle-confirmation/{vehicleDemandConfirmationId:int}")]
        public async Task<IActionResult> GetByVehicleConfirmation(int vehicleDemandConfirmationId)
        {
            var record = await _context.TransportUtilizations
                .AsNoTracking()
                .FirstOrDefaultAsync(x => x.VehicleDemandConfirmationId == vehicleDemandConfirmationId);

            if (record == null)
                return NotFound(new { message = "Transport Utilization record was not found." });

            return Ok(record);
        }

        // GET: api/transport-utilization/12/attachment/loaded-tally-sheet
        // Files are private: the authenticated API streams them from App_Data, never from wwwroot.
        [HttpGet("{vehicleDemandConfirmationId:int}/attachment/{attachmentType}")]
        [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
        public async Task<IActionResult> DownloadAttachment(
            int vehicleDemandConfirmationId,
            string attachmentType)
        {
            var record = await _context.TransportUtilizations
                .AsNoTracking()
                .FirstOrDefaultAsync(x => x.VehicleDemandConfirmationId == vehicleDemandConfirmationId);

            if (record == null)
                return NotFound(new { message = "Transport Utilization record was not found." });

            var storedName = attachmentType.ToLowerInvariant() switch
            {
                "loaded-tally-sheet" => record.LoadedTallySheetReference,
                "rt-voucher" => record.RTVoucherReference,
                _ => null
            };

            if (!IsManagedAttachmentName(storedName))
                return NotFound(new { message = "No uploaded file is available for this field." });

            var safeName = Path.GetFileName(storedName!);
            var fullPath = Path.Combine(GetAttachmentDirectory(), safeName);
            if (!System.IO.File.Exists(fullPath))
                return NotFound(new { message = "The uploaded file is missing from storage." });

            var extension = Path.GetExtension(safeName).ToLowerInvariant();
            var downloadName = attachmentType.Equals("rt-voucher", StringComparison.OrdinalIgnoreCase)
                ? $"RT-Voucher-{vehicleDemandConfirmationId}{extension}"
                : $"Loaded-Tally-Sheet-{vehicleDemandConfirmationId}{extension}";

            return PhysicalFile(
                fullPath,
                GetContentType(extension),
                downloadName,
                enableRangeProcessing: true);
        }

        // POST: api/transport-utilization/12
        // Multipart/form-data is used so both supporting documents can be uploaded with Part II.
        [HttpPost("{vehicleDemandConfirmationId:int}")]
        [RequestSizeLimit(MaxRequestBytes)]
        [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes)]
        public async Task<IActionResult> Create(
            int vehicleDemandConfirmationId,
            [FromForm] SaveTransportUtilizationRequest request)
        {
            if (!ModelState.IsValid)
                return ValidationProblem(ModelState);

            var vehicle = await _context.VehicleDemandConfirmations
                .Include(x => x.Indent)
                .FirstOrDefaultAsync(x => x.VehicleDemandConfirmationId == vehicleDemandConfirmationId);

            if (vehicle == null)
                return NotFound(new { message = "Vehicle demand confirmation was not found." });

            if (vehicle.Indent == null || vehicle.Indent.Status != VehicleDemandConfirmed)
                return Conflict(new { message = "Transport Utilization can be recorded only after the indent's vehicle demand is confirmed." });

            var exists = await _context.TransportUtilizations
                .AnyAsync(x => x.VehicleDemandConfirmationId == vehicleDemandConfirmationId);

            if (exists)
                return Conflict(new { message = "Transport Utilization has already been recorded for this vehicle. Use View / Edit to update it." });

            var validationMessage = ValidateRequest(request);
            if (validationMessage != null)
                return BadRequest(new { message = validationMessage });

            var tallyResult = await ReadAndValidateUploadAsync(request.LoadedTallySheetFile, "Loaded Tally Sheet");
            if (tallyResult.Error != null)
                return BadRequest(new { message = tallyResult.Error });

            var voucherResult = await ReadAndValidateUploadAsync(request.RTVoucherFile, "R&T Voucher");
            if (voucherResult.Error != null)
                return BadRequest(new { message = voucherResult.Error });

            string? savedTallyName = null;
            string? savedVoucherName = null;

            try
            {
                if (tallyResult.Upload != null)
                    savedTallyName = await SaveUploadAsync(tallyResult.Upload);

                if (voucherResult.Upload != null)
                    savedVoucherName = await SaveUploadAsync(voucherResult.Upload);

                var record = new TransportUtilization
                {
                    VehicleDemandConfirmationId = vehicle.VehicleDemandConfirmationId,
                    VehicleRegistrationNumber = vehicle.VehicleNumber,
                    DriverName = vehicle.DriverName,
                    DriverRegistrationNumber = vehicle.LicenseNumber,
                    TransportReceivedDateTime = request.TransportReceivedDateTime!.Value,
                    TransportReceivedNumber = Clean(request.TransportReceivedNumber),
                    JourneyFrom = request.JourneyFrom!.Trim(),
                    JourneyTo = request.JourneyTo!.Trim(),
                    StoresPersonnelLoadedDetails = request.StoresPersonnelLoadedDetails!.Trim(),
                    // These existing nullable columns now store generated private file names, not free-text references.
                    LoadedTallySheetReference = savedTallyName,
                    RTVoucherReference = savedVoucherName,
                    TransportLeftDepotDateTime = request.TransportLeftDepotDateTime!.Value,
                    UtilizingUnitStation = request.UtilizingUnitStation!.Trim(),
                    UtilizingOfficerRankNameDesignation = request.UtilizingOfficerRankNameDesignation!.Trim(),
                    UtilizingOfficerDate = request.UtilizingOfficerDate!.Value.Date,
                    LoadingSupervisedBy = request.LoadingSupervisedBy!.Trim(),
                    DriverSignatureObtained = request.DriverSignatureObtained,
                    CreatedBy = User.Identity?.Name,
                    CreatedAt = DateTime.Now
                };

                _context.TransportUtilizations.Add(record);
                await _context.SaveChangesAsync();

                return CreatedAtAction(
                    nameof(GetByVehicleConfirmation),
                    new { vehicleDemandConfirmationId },
                    new
                    {
                        message = "Transport Utilization Part II saved successfully.",
                        record.TransportUtilizationId,
                        record.VehicleDemandConfirmationId,
                        record.CreatedAt
                    });
            }
            catch
            {
                TryDeleteStoredFile(savedTallyName);
                TryDeleteStoredFile(savedVoucherName);
                throw;
            }
        }

        // PUT: api/transport-utilization/12
        // When no new file is selected, the existing attachment is retained.
        [HttpPut("{vehicleDemandConfirmationId:int}")]
        [RequestSizeLimit(MaxRequestBytes)]
        [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes)]
        public async Task<IActionResult> Update(
            int vehicleDemandConfirmationId,
            [FromForm] SaveTransportUtilizationRequest request)
        {
            if (!ModelState.IsValid)
                return ValidationProblem(ModelState);

            var record = await _context.TransportUtilizations
                .FirstOrDefaultAsync(x => x.VehicleDemandConfirmationId == vehicleDemandConfirmationId);

            if (record == null)
                return NotFound(new { message = "Transport Utilization record was not found." });

            var validationMessage = ValidateRequest(request);
            if (validationMessage != null)
                return BadRequest(new { message = validationMessage });

            var tallyResult = await ReadAndValidateUploadAsync(request.LoadedTallySheetFile, "Loaded Tally Sheet");
            if (tallyResult.Error != null)
                return BadRequest(new { message = tallyResult.Error });

            var voucherResult = await ReadAndValidateUploadAsync(request.RTVoucherFile, "R&T Voucher");
            if (voucherResult.Error != null)
                return BadRequest(new { message = voucherResult.Error });

            var oldTallyName = record.LoadedTallySheetReference;
            var oldVoucherName = record.RTVoucherReference;
            string? newTallyName = null;
            string? newVoucherName = null;

            try
            {
                if (tallyResult.Upload != null)
                    newTallyName = await SaveUploadAsync(tallyResult.Upload);

                if (voucherResult.Upload != null)
                    newVoucherName = await SaveUploadAsync(voucherResult.Upload);

                record.TransportReceivedDateTime = request.TransportReceivedDateTime!.Value;
                record.TransportReceivedNumber = Clean(request.TransportReceivedNumber);
                record.JourneyFrom = request.JourneyFrom!.Trim();
                record.JourneyTo = request.JourneyTo!.Trim();
                record.StoresPersonnelLoadedDetails = request.StoresPersonnelLoadedDetails!.Trim();
                if (newTallyName != null)
                    record.LoadedTallySheetReference = newTallyName;
                if (newVoucherName != null)
                    record.RTVoucherReference = newVoucherName;
                record.TransportLeftDepotDateTime = request.TransportLeftDepotDateTime!.Value;
                record.UtilizingUnitStation = request.UtilizingUnitStation!.Trim();
                record.UtilizingOfficerRankNameDesignation = request.UtilizingOfficerRankNameDesignation!.Trim();
                record.UtilizingOfficerDate = request.UtilizingOfficerDate!.Value.Date;
                record.LoadingSupervisedBy = request.LoadingSupervisedBy!.Trim();
                record.DriverSignatureObtained = request.DriverSignatureObtained;
                record.UpdatedBy = User.Identity?.Name;
                record.UpdatedAt = DateTime.Now;

                await _context.SaveChangesAsync();
            }
            catch
            {
                TryDeleteStoredFile(newTallyName);
                TryDeleteStoredFile(newVoucherName);
                throw;
            }

            // Delete replaced files only after the database has safely saved the new file names.
            if (newTallyName != null && !string.Equals(oldTallyName, newTallyName, StringComparison.Ordinal))
                TryDeleteStoredFile(oldTallyName);
            if (newVoucherName != null && !string.Equals(oldVoucherName, newVoucherName, StringComparison.Ordinal))
                TryDeleteStoredFile(oldVoucherName);

            return Ok(new
            {
                message = "Transport Utilization record updated successfully.",
                record.TransportUtilizationId,
                record.VehicleDemandConfirmationId,
                record.UpdatedAt
            });
        }

        private static string? ValidateRequest(SaveTransportUtilizationRequest request)
        {
            if (!request.TransportReceivedDateTime.HasValue ||
                !request.TransportLeftDepotDateTime.HasValue ||
                !request.UtilizingOfficerDate.HasValue)
                return "Enter the transport received date/time, transport left depot date/time and officer date.";

            if (request.TransportLeftDepotDateTime.Value < request.TransportReceivedDateTime.Value)
                return "Transport Left Depot date/time cannot be earlier than Transport Received date/time.";

            if (string.IsNullOrWhiteSpace(request.JourneyFrom) ||
                string.IsNullOrWhiteSpace(request.JourneyTo) ||
                string.IsNullOrWhiteSpace(request.StoresPersonnelLoadedDetails) ||
                string.IsNullOrWhiteSpace(request.UtilizingUnitStation) ||
                string.IsNullOrWhiteSpace(request.UtilizingOfficerRankNameDesignation) ||
                string.IsNullOrWhiteSpace(request.LoadingSupervisedBy))
                return "Complete Journey From/To, stores/personnel loaded, station, officer details and loading supervisor.";

            if (!request.DriverSignatureObtained)
                return "Confirm that the driver's signature has been obtained on the source form.";

            return null;
        }

        private static async Task<(UploadedDocument? Upload, string? Error)> ReadAndValidateUploadAsync(
            IFormFile? file,
            string fieldLabel)
        {
            if (file == null || file.Length == 0)
                return (null, null);

            if (file.Length > MaxAttachmentBytes)
                return (null, $"{fieldLabel} file must be 10 MB or smaller.");

            await using var input = file.OpenReadStream();
            using var memory = new MemoryStream();
            await input.CopyToAsync(memory);
            var bytes = memory.ToArray();

            var detected = DetectFileType(bytes);
            if (detected == null)
                return (null, $"{fieldLabel} must be a valid PDF, JPEG, PNG or WebP file/photo.");

            return (new UploadedDocument(bytes, detected.Value.Extension, detected.Value.ContentType), null);
        }

        private static (string Extension, string ContentType)? DetectFileType(byte[] bytes)
        {
            if (bytes.Length >= 5 && Encoding.ASCII.GetString(bytes, 0, 5) == "%PDF-")
                return (".pdf", "application/pdf");

            if (bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
                return (".jpg", "image/jpeg");

            if (bytes.Length >= 8 &&
                bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47 &&
                bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A)
                return (".png", "image/png");

            if (bytes.Length >= 12 &&
                bytes[0] == (byte)'R' && bytes[1] == (byte)'I' && bytes[2] == (byte)'F' && bytes[3] == (byte)'F' &&
                bytes[8] == (byte)'W' && bytes[9] == (byte)'E' && bytes[10] == (byte)'B' && bytes[11] == (byte)'P')
                return (".webp", "image/webp");

            return null;
        }

        private async Task<string> SaveUploadAsync(UploadedDocument upload)
        {
            var directory = GetAttachmentDirectory();
            Directory.CreateDirectory(directory);
            var fileName = $"{Guid.NewGuid():N}{upload.Extension}";
            var fullPath = Path.Combine(directory, fileName);
            await System.IO.File.WriteAllBytesAsync(fullPath, upload.Bytes);
            return fileName;
        }

        private string GetAttachmentDirectory()
            => Path.Combine(_environment.ContentRootPath, "App_Data", "TransportUtilizationDocuments");

        private static bool IsManagedAttachmentName(string? fileName)
        {
            if (string.IsNullOrWhiteSpace(fileName) || fileName != Path.GetFileName(fileName))
                return false;

            var extension = Path.GetExtension(fileName).ToLowerInvariant();
            if (extension is not ".pdf" and not ".jpg" and not ".png" and not ".webp")
                return false;

            return Guid.TryParseExact(Path.GetFileNameWithoutExtension(fileName), "N", out _);
        }

        private static string GetContentType(string extension) => extension.ToLowerInvariant() switch
        {
            ".pdf" => "application/pdf",
            ".jpg" => "image/jpeg",
            ".png" => "image/png",
            ".webp" => "image/webp",
            _ => "application/octet-stream"
        };

        private void TryDeleteStoredFile(string? fileName)
        {
            if (!IsManagedAttachmentName(fileName))
                return;

            try
            {
                var path = Path.Combine(GetAttachmentDirectory(), Path.GetFileName(fileName!));
                if (System.IO.File.Exists(path))
                    System.IO.File.Delete(path);
            }
            catch
            {
                // Do not hide the original database or upload error if file cleanup fails.
            }
        }

        private static string? Clean(string? value)
            => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        private sealed record UploadedDocument(byte[] Bytes, string Extension, string ContentType);
    }
}
